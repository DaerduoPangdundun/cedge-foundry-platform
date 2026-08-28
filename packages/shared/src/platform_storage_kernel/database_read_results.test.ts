import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS
} from "../platform_dataset_kernel.js";
import {
  PLATFORM_STORAGE_KERNEL,
  PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS_TABLE_ID,
  platformStorageKernelCatalog,
  platformStorageKernelDatabaseReadResult
} from "../platform_storage_kernel.js";

describe("platform storage kernel database read results", () => {
  it("returns governed database read results from planned reads", () => {
    const readyCatalog = platformStorageKernelCatalog();

    const readyResult = platformStorageKernelDatabaseReadResult({
      catalog: readyCatalog,
      tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction,
      columnIds: ["recordId", "member"]
    });

    assert.equal(readyResult.decision, "allow");
    assert.equal(readyResult.status, "ready");
    assert.equal(readyResult.issueCount, 0);
    assert.equal(readyResult.readContract.status, "serve_current_view");
    assert.deepEqual(readyResult.readContract.issueTypes, []);
    assertReadContractDigestClosure(readyResult);
    assert.deepEqual(readyResult.readContract.planning, {
      decision: "allow",
      recommendedAction: "serve_current_view",
      planDigest: readyResult.plan.planDigest,
      planContractDigest: readyResult.plan.contract.digest,
      scopeContractDigest: readyResult.plan.contract.scope.digest,
      governanceContractDigest: readyResult.plan.contract.governance.digest,
      actionContractDigest: readyResult.plan.contract.recommendedAction.digest,
      governanceStatus: "ready",
      governanceIssueTypes: [],
      actionIssueTypes: [],
      digest: readyResult.readContract.planning.digest
    });
    assert.deepEqual(readyResult.readContract.scope, {
      databaseId: readyResult.plan.databaseId,
      databaseVersion: readyResult.plan.databaseVersion,
      tableId: readyResult.tableId,
      schemaId: readyResult.plan.schemaId,
      schemaDigest: readyResult.plan.schemaDigest,
      requestedColumnIds: ["recordId", "member"],
      availableColumnIds: ["recordId", "member"],
      missingColumnIds: [],
      duplicateColumnIds: [],
      recordAccessMode: "table_scan",
      recordAccessIndexIds: [],
      filters: [],
      missingFilterColumnIds: [],
      filterIndexStatus: "none",
      filterIndexIds: [],
      readableColumnIds: ["recordId", "member"],
      page: { nextAfterRecordId: null },
      scannedRecordCount: 0,
      matchedRecordCount: 0,
      recordCount: readyResult.recordCount,
      rowCount: readyResult.rowCount,
      digest: readyResult.readContract.scope.digest
    });
    assert.ok(readyResult.readContract.digest.includes(`table:${readyResult.tableId}`));
    assert.deepEqual(readyResult.readContract.integrity, {
      issueCount: 0,
      plan: { status: "ready", issueCount: 0 },
      page: { status: "ready", issueCount: 0 },
      row: { status: "ready", issueCount: 0 },
      cell: { status: "ready", issueCount: 0 },
      digest: readyResult.readContract.integrity.digest
    });
    assert.match(readyResult.readContract.digest, /serve_current_view\|none\|issues:0,plan:ready:0,page:ready:0,row:ready:0,cell:ready:0$/);
    assert.equal(readyResult.plan.decision, "allow");
    assert.equal(readyResult.plan.recordAccessMode, "table_scan");
    assert.deepEqual(readyResult.plan.recordAccessIndexIds, []);
    assert.deepEqual(readyResult.readableColumnIds, ["recordId", "member"]);
    assert.deepEqual(readyResult.orderBy, [{
      columnId: "recordId",
      direction: "asc",
      unique: true
    }]);
    assert.deepEqual(readyResult.page, {
      nextAfterRecordId: null
    });
    assert.equal(readyResult.columnCount, 2);
    assert.deepEqual(readyResult.columns.map((column) => ({
      id: column.id,
      type: column.type,
      required: column.required,
      ordinal: column.ordinal,
      primaryKey: column.primaryKey,
      allowedValues: column.allowedValues
    })), [{
      id: "recordId",
      type: "string",
      required: true,
      ordinal: 0,
      primaryKey: true,
      allowedValues: undefined
    }, {
      id: "member",
      type: "enum",
      required: true,
      ordinal: 1,
      primaryKey: false,
      allowedValues: ["dataset"]
    }]);
    assert.equal(readyResult.resultDigest, [
      "platform_storage_kernel.database.read_result",
      readyResult.plan.contract.digest,
      readyResult.plan.databaseId,
      readyResult.plan.databaseVersion,
      readyResult.tableId,
      readyResult.plan.schemaDigest,
      "recordId,member",
      "after:root,limit:all,next:none",
      "page_integrity:0:none",
      "row_integrity:ready:0:none",
      "cell_integrity:ready:0:none",
      0,
      "empty"
    ].join("|"));
    assert.ok(readyResult.resultDigest.includes(readyResult.plan.contract.digest));
    assert.ok(readyResult.resultDigest.includes(readyResult.plan.planDigest));
    assert.equal(readyResult.recordCount, 0);
    assert.equal(readyResult.rowCount, 0);
    assert.equal(readyResult.pageIntegrityStatus, "ready");
    assert.equal(readyResult.pageIssueCount, 0);
    assert.deepEqual(readyResult.pageIssues, []);
    assert.equal(readyResult.rowIntegrityStatus, "ready");
    assert.equal(readyResult.rowIssueCount, 0);
    assert.deepEqual(readyResult.rowIssues, []);
    assert.equal(readyResult.cellIntegrityStatus, "ready");
    assert.equal(readyResult.cellIssueCount, 0);
    assert.deepEqual(readyResult.cellIssues, []);
    assert.deepEqual(readyResult.records, []);
    assert.deepEqual(readyResult.rows, []);

    const recordCatalog = platformStorageKernelCatalog({
      projectionRecords: {
        dataset_transaction: [{
          tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction,
          recordId: "tx-1",
          member: "dataset",
          provider: "project_resource_files",
          payload: { transactionId: "tx-1" }
        }]
      }
    });
    const recordResult = platformStorageKernelDatabaseReadResult({
      catalog: recordCatalog,
      tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction,
      columnIds: ["recordId", "member"],
      recordId: "tx-1"
    });

    assert.equal(recordResult.decision, "allow");
    assert.equal(recordResult.recordCount, 1);
    assert.equal(recordResult.rowCount, 1);
    assert.deepEqual(recordResult.record, {
      tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction,
      recordId: "tx-1",
      member: "dataset",
      provider: "project_resource_files",
      payload: { transactionId: "tx-1" }
    });
    assert.deepEqual(recordResult.row, {
      recordId: "tx-1",
      values: {
        recordId: "tx-1",
        member: "dataset"
      }
    });
    assert.deepEqual(recordResult.rows, [recordResult.row]);
    assert.equal(recordResult.readContract.scope.recordAccessMode, "point_lookup");
    assert.deepEqual(recordResult.readContract.scope.recordAccessIndexIds, [`${PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction}.index.primary_key`]);
    assert.equal(recordResult.resultDigest, [
      "platform_storage_kernel.database.read_result",
      recordResult.plan.contract.digest,
      recordResult.plan.databaseId,
      recordResult.plan.databaseVersion,
      recordResult.tableId,
      recordResult.plan.schemaDigest,
      "recordId,member",
      "after:root,limit:all,next:none",
      "page_integrity:0:none",
      "row_integrity:ready:0:none",
      "cell_integrity:ready:0:none",
      1,
      '"tx-1":{member:"dataset",recordId:"tx-1"}'
    ].join("|"));

    const residualPointFilterResult = platformStorageKernelDatabaseReadResult({
      catalog: recordCatalog,
      tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction,
      columnIds: ["recordId", "member"],
      recordId: "tx-1",
      filters: [{ columnId: "member", operator: "equals", value: "dataset" }]
    });

    assert.equal(residualPointFilterResult.decision, "allow");
    assert.equal(residualPointFilterResult.status, "ready");
    assert.equal(residualPointFilterResult.plan.recordAccessMode, "point_lookup");
    assert.equal(residualPointFilterResult.plan.filterIndexStatus, "residual");
    assert.equal(residualPointFilterResult.readContract.scope.filterIndexStatus, "residual");
    assert.equal(residualPointFilterResult.scannedRecordCount, 1);
    assert.equal(residualPointFilterResult.matchedRecordCount, 1);
    assert.equal(residualPointFilterResult.recordCount, 1);

    const delimitedRecordCatalog = platformStorageKernelCatalog({
      projectionRecords: {
        dataset_transaction: [{
          tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction,
          recordId: "tx:1;stable",
          member: "dataset",
          provider: "project_resource_files",
          payload: { transactionId: "tx:1;stable" }
        }]
      }
    });
    const delimitedRecordResult = platformStorageKernelDatabaseReadResult({
      catalog: delimitedRecordCatalog,
      tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction,
      columnIds: ["recordId", "member"],
      recordId: "tx:1;stable"
    });

    assert.equal(delimitedRecordResult.decision, "allow");
    assert.equal(delimitedRecordResult.recordCount, 1);
    assert.match(delimitedRecordResult.resultDigest, /"tx:1;stable":\{member:"dataset",recordId:"tx:1;stable"\}$/);

    const pointReadPagingConflictResult = platformStorageKernelDatabaseReadResult({
      catalog: recordCatalog,
      tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction,
      columnIds: ["recordId", "member"],
      recordId: "tx-1",
      limit: 1
    });

    assert.equal(pointReadPagingConflictResult.decision, "allow");
    assert.equal(pointReadPagingConflictResult.status, "partial");
    assert.equal(pointReadPagingConflictResult.issueCount, 1);
    assert.equal(pointReadPagingConflictResult.readContract.status, "partial_result");
    assert.deepEqual(pointReadPagingConflictResult.readContract.issueTypes, ["point_read_paging_conflict"]);
    assert.deepEqual(pointReadPagingConflictResult.readContract.scope.page, { limit: 1, nextAfterRecordId: null });
    assert.equal(pointReadPagingConflictResult.readContract.scope.recordCount, 0);
    assert.equal(pointReadPagingConflictResult.readContract.scope.rowCount, 0);
    assert.deepEqual(pointReadPagingConflictResult.readContract.integrity, {
      issueCount: 1,
      plan: { status: "ready", issueCount: 0 },
      page: { status: "partial", issueCount: 1 },
      row: { status: "ready", issueCount: 0 },
      cell: { status: "ready", issueCount: 0 },
      digest: pointReadPagingConflictResult.readContract.integrity.digest
    });
    assert.match(pointReadPagingConflictResult.readContract.digest, /partial_result\|point_read_paging_conflict\|issues:1,plan:ready:0,page:partial:1,row:ready:0,cell:ready:0$/);
    assert.deepEqual(pointReadPagingConflictResult.page, {
      limit: 1,
      nextAfterRecordId: null
    });
    assert.equal(pointReadPagingConflictResult.pageIntegrityStatus, "partial");
    assert.deepEqual(pointReadPagingConflictResult.pageIssues, [{
      issueType: "point_read_paging_conflict",
      issueCount: 1,
      limit: 1,
      availableRecordCount: 1
    }]);
    assert.equal(pointReadPagingConflictResult.rowIntegrityStatus, "ready");
    assert.equal(pointReadPagingConflictResult.cellIntegrityStatus, "ready");
    assert.equal(pointReadPagingConflictResult.recordCount, 0);
    assert.equal(pointReadPagingConflictResult.rowCount, 0);
    assert.match(
      pointReadPagingConflictResult.resultDigest,
      /page_integrity:1:point_read_paging_conflict:1:1:no_after_record:1\|row_integrity:ready:0:none\|cell_integrity:ready:0:none\|0\|empty$/
    );

    const pointReadFilterConflictResult = platformStorageKernelDatabaseReadResult({
      catalog: recordCatalog,
      tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction,
      columnIds: ["recordId", "member"],
      recordId: "tx-1",
      filters: [{ columnId: "recordId", operator: "equals", value: "tx-2" }]
    });

    assert.equal(pointReadFilterConflictResult.decision, "block");
    assert.equal(pointReadFilterConflictResult.status, "partial");
    assert.equal(pointReadFilterConflictResult.readContract.status, "blocked_plan");
    assert.deepEqual(pointReadFilterConflictResult.readContract.issueTypes, ["point_read_filter_conflict"]);
    assert.deepEqual(pointReadFilterConflictResult.records, []);
    assert.deepEqual(pointReadFilterConflictResult.rows, []);

    const missingRecordResult = platformStorageKernelDatabaseReadResult({
      catalog: recordCatalog,
      tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction,
      columnIds: ["recordId", "member"],
      recordId: "tx:missing;record"
    });

    assert.equal(missingRecordResult.decision, "allow");
    assert.equal(missingRecordResult.status, "partial");
    assert.equal(missingRecordResult.issueCount, 1);
    assert.equal(missingRecordResult.readContract.status, "partial_result");
    assert.deepEqual(missingRecordResult.readContract.issueTypes, ["missing_record"]);
    assert.deepEqual(missingRecordResult.readContract.integrity.row, { status: "partial", issueCount: 1 });
    assert.equal(missingRecordResult.recordCount, 0);
    assert.equal(missingRecordResult.rowCount, 0);
    assert.equal(missingRecordResult.rowIntegrityStatus, "partial");
    assert.deepEqual(missingRecordResult.rowIssues, [{
      issueType: "missing_record",
      issueCount: 1,
      recordId: "tx:missing;record",
      primaryKey: "recordId",
      occurrenceCount: 0
    }]);
    assert.equal(missingRecordResult.cellIntegrityStatus, "ready");
    assert.deepEqual(missingRecordResult.cellIssues, []);
    assert.match(
      missingRecordResult.resultDigest,
      /row_integrity:partial:1:missing_record:1:"tx:missing;record":"recordId":0\|cell_integrity:ready:0:none\|0\|empty$/
    );

    const emptyRecordIdResult = platformStorageKernelDatabaseReadResult({
      catalog: recordCatalog,
      tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction,
      columnIds: ["recordId", "member"],
      recordId: ""
    });

    assert.equal(emptyRecordIdResult.decision, "allow");
    assert.equal(emptyRecordIdResult.status, "partial");
    assert.equal(emptyRecordIdResult.recordId, "");
    assert.equal(emptyRecordIdResult.plan.recordId, "");
    assert.equal(emptyRecordIdResult.readContract.scope.recordId, "");
    assert.deepEqual(emptyRecordIdResult.readContract.issueTypes, ["missing_record"]);
    assert.deepEqual(emptyRecordIdResult.rowIssues, [{
      issueType: "missing_record",
      issueCount: 1,
      recordId: "",
      primaryKey: "recordId",
      occurrenceCount: 0
    }]);
    assert.match(
      emptyRecordIdResult.resultDigest,
      /row_integrity:partial:1:missing_record:1:"":"recordId":0\|cell_integrity:ready:0:none\|0\|empty$/
    );

    const emptyRecordIdPagingConflictResult = platformStorageKernelDatabaseReadResult({
      catalog: recordCatalog,
      tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction,
      columnIds: ["recordId", "member"],
      recordId: "",
      limit: 1
    });

    assert.equal(emptyRecordIdPagingConflictResult.decision, "allow");
    assert.equal(emptyRecordIdPagingConflictResult.pageIntegrityStatus, "partial");
    assert.deepEqual(emptyRecordIdPagingConflictResult.pageIssues, [{
      issueType: "point_read_paging_conflict",
      issueCount: 1,
      limit: 1,
      availableRecordCount: 0
    }]);
    assert.deepEqual(emptyRecordIdPagingConflictResult.readContract.issueTypes, [
      "point_read_paging_conflict",
      "missing_record"
    ]);

    const unorderedRecordCatalog = platformStorageKernelCatalog({
      projectionRecords: {
        dataset_transaction: [{
          tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction,
          recordId: "tx-2",
          member: "dataset",
          provider: "project_resource_files",
          payload: { transactionId: "tx-2" }
        }, {
          tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction,
          recordId: "tx-1",
          member: "dataset",
          provider: "project_resource_files",
          payload: { transactionId: "tx-1" }
        }]
      }
    });
    const orderedResult = platformStorageKernelDatabaseReadResult({
      catalog: unorderedRecordCatalog,
      tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction,
      columnIds: ["recordId", "member"]
    });

    assert.deepEqual(orderedResult.records.map((record) =>
      (record as { recordId?: string }).recordId
    ), ["tx-1", "tx-2"]);
    assert.deepEqual(orderedResult.rows.map((row) => row.recordId), ["tx-1", "tx-2"]);
    assert.match(orderedResult.resultDigest, /"tx-1":\{member:"dataset",recordId:"tx-1"\};"tx-2":\{member:"dataset",recordId:"tx-2"\}$/);

    const filteredResult = platformStorageKernelDatabaseReadResult({
      catalog: unorderedRecordCatalog,
      tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction,
      columnIds: ["recordId", "member"],
      filters: [{ columnId: "recordId", operator: "equals", value: "tx-2" }]
    });

    assert.equal(filteredResult.decision, "allow");
    assert.equal(filteredResult.status, "ready");
    assert.deepEqual(filteredResult.plan.filters, [{ columnId: "recordId", operator: "equals", value: "tx-2" }]);
    assert.deepEqual(filteredResult.readContract.scope.filters, filteredResult.plan.filters);
    assert.equal(filteredResult.plan.recordAccessMode, "point_lookup");
    assert.equal(filteredResult.readContract.scope.recordAccessMode, "point_lookup");
    assert.equal(filteredResult.plan.filterIndexStatus, "indexed");
    assert.deepEqual(filteredResult.readContract.scope.filterIndexIds, filteredResult.plan.filterIndexIds);
    assert.deepEqual(filteredResult.rows.map((row) => row.recordId), ["tx-2"]);
    assert.equal(filteredResult.scannedRecordCount, 1);
    assert.equal(filteredResult.matchedRecordCount, 1);
    assert.equal(filteredResult.recordCount, 1);
    assert.equal(filteredResult.rowCount, 1);
    assert.equal(filteredResult.readContract.scope.scannedRecordCount, 1);
    assert.equal(filteredResult.readContract.scope.matchedRecordCount, 1);
    assert.match(filteredResult.plan.contract.scope.digest, /filters:recordId:equals:"tx-2"/);
    assert.match(filteredResult.readContract.scope.digest, /filters:recordId:equals:"tx-2"/);
    assert.match(filteredResult.readContract.scope.digest, /scanned:1\|matched:1\|records:1\|rows:1$/);
    assert.match(filteredResult.resultDigest, /"tx-2":\{member:"dataset",recordId:"tx-2"\}$/);

    const filteredOutsideProjectionResult = platformStorageKernelDatabaseReadResult({
      catalog: unorderedRecordCatalog,
      tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction,
      columnIds: ["member"],
      filters: [{ columnId: "recordId", operator: "equals", value: "tx-2" }]
    });

    assert.equal(filteredOutsideProjectionResult.decision, "allow");
    assert.equal(filteredOutsideProjectionResult.status, "ready");
    assert.equal(filteredOutsideProjectionResult.plan.recordAccessMode, "point_lookup");
    assert.equal(filteredOutsideProjectionResult.scannedRecordCount, 1);
    assert.equal(filteredOutsideProjectionResult.matchedRecordCount, 1);
    assert.equal(filteredOutsideProjectionResult.recordCount, 1);
    assert.deepEqual(filteredOutsideProjectionResult.readableColumnIds, ["member"]);
    assert.deepEqual(filteredOutsideProjectionResult.columns.map((column) => column.id), ["member"]);
    assert.deepEqual(filteredOutsideProjectionResult.rows, [{
      recordId: "tx-2",
      values: { member: "dataset" }
    }]);

    const firstRelationForStrictFilter = readyCatalog.kernel.providerPrimitiveRelations[0];
    assert.ok(firstRelationForStrictFilter);
    const strictFilterResult = platformStorageKernelDatabaseReadResult({
      catalog: {
        database: readyCatalog.database,
        projectionIntegrity: readyCatalog.projectionIntegrity,
        systemTableRecords: {
          ...readyCatalog.systemTableRecords,
          [PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS_TABLE_ID]: [{
            tableId: PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS_TABLE_ID,
            ...firstRelationForStrictFilter,
            id: 42
          }, {
            tableId: PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS_TABLE_ID,
            member: firstRelationForStrictFilter.member,
            provider: firstRelationForStrictFilter.provider,
            primitive: firstRelationForStrictFilter.primitive
          }] as never
        }
      },
      tableId: PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS_TABLE_ID,
      columnIds: ["id", "member"],
      filters: [{ columnId: "id", operator: "equals", value: "42" }]
    });

    assert.equal(strictFilterResult.decision, "allow");
    assert.equal(strictFilterResult.status, "ready");
    assert.equal(strictFilterResult.plan.recordAccessMode, "point_lookup");
    assert.equal(strictFilterResult.scannedRecordCount, 1);
    assert.equal(strictFilterResult.matchedRecordCount, 0);
    assert.equal(strictFilterResult.recordCount, 0);
    assert.deepEqual(strictFilterResult.records, []);
    assert.deepEqual(strictFilterResult.rows, []);
    assert.match(strictFilterResult.readContract.scope.digest, /filters:id:equals:"42"/);
    assert.match(strictFilterResult.readContract.scope.digest, /scanned:1\|matched:0\|records:0\|rows:0$/);

    const invalidFilterResult = platformStorageKernelDatabaseReadResult({
      catalog: unorderedRecordCatalog,
      tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction,
      columnIds: ["recordId", "member"],
      filters: [{ columnId: "recordId", operator: "contains", value: "tx" } as never]
    });

    assert.equal(invalidFilterResult.decision, "block");
    assert.equal(invalidFilterResult.status, "partial");
    assert.equal(invalidFilterResult.readContract.status, "blocked_plan");
    assert.deepEqual(invalidFilterResult.readContract.issueTypes, ["invalid_filter_operator"]);
    assert.deepEqual(invalidFilterResult.records, []);
    assert.deepEqual(invalidFilterResult.rows, []);
    assert.match(invalidFilterResult.readContract.digest, /blocked_plan\|invalid_filter_operator/);

    const invalidFilterEnumValueResult = platformStorageKernelDatabaseReadResult({
      catalog: unorderedRecordCatalog,
      tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction,
      columnIds: ["recordId", "member"],
      filters: [{ columnId: "member", operator: "equals", value: "mirror" }]
    });

    assert.equal(invalidFilterEnumValueResult.decision, "block");
    assert.equal(invalidFilterEnumValueResult.status, "partial");
    assert.equal(invalidFilterEnumValueResult.readContract.status, "blocked_plan");
    assert.deepEqual(invalidFilterEnumValueResult.readContract.issueTypes, ["invalid_filter_enum_value"]);
    assert.deepEqual(invalidFilterEnumValueResult.records, []);
    assert.deepEqual(invalidFilterEnumValueResult.rows, []);

    const duplicateFilterResult = platformStorageKernelDatabaseReadResult({
      catalog: unorderedRecordCatalog,
      tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction,
      columnIds: ["recordId", "member"],
      filters: [
        { columnId: "recordId", operator: "equals", value: "tx-1" },
        { columnId: "recordId", operator: "equals", value: "tx-2" }
      ]
    });

    assert.equal(duplicateFilterResult.decision, "block");
    assert.equal(duplicateFilterResult.status, "partial");
    assert.equal(duplicateFilterResult.readContract.status, "blocked_plan");
    assert.deepEqual(duplicateFilterResult.readContract.issueTypes, ["duplicate_filter_column"]);
    assert.deepEqual(duplicateFilterResult.readContract.scope.filterIndexIds, [`${PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction}.index.primary_key`]);
    assert.deepEqual(duplicateFilterResult.records, []);
    assert.deepEqual(duplicateFilterResult.rows, []);

    const invalidFilterColumnTypeResult = platformStorageKernelDatabaseReadResult({
      catalog: unorderedRecordCatalog,
      tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction,
      columnIds: ["recordId", "member"],
      filters: [{ columnId: "payload", operator: "equals", value: "anything" }]
    });

    assert.equal(invalidFilterColumnTypeResult.decision, "block");
    assert.equal(invalidFilterColumnTypeResult.status, "partial");
    assert.equal(invalidFilterColumnTypeResult.readContract.status, "blocked_plan");
    assert.deepEqual(invalidFilterColumnTypeResult.readContract.issueTypes, ["invalid_filter_column_type"]);
    assert.deepEqual(invalidFilterColumnTypeResult.records, []);
    assert.deepEqual(invalidFilterColumnTypeResult.rows, []);

    const firstPageResult = platformStorageKernelDatabaseReadResult({
      catalog: unorderedRecordCatalog,
      tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction,
      columnIds: ["recordId", "member"],
      limit: 1
    });
    const secondPageResult = platformStorageKernelDatabaseReadResult({
      catalog: unorderedRecordCatalog,
      tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction,
      columnIds: ["recordId", "member"],
      limit: 1,
      afterRecordId: firstPageResult.page.nextAfterRecordId ?? undefined
    });

    assert.deepEqual(firstPageResult.page, {
      limit: 1,
      nextAfterRecordId: "tx-1"
    });
    assert.equal(firstPageResult.scannedRecordCount, 2);
    assert.equal(firstPageResult.matchedRecordCount, 2);
    assert.equal(firstPageResult.recordCount, 1);
    assert.deepEqual(firstPageResult.rows.map((row) => row.recordId), ["tx-1"]);
    assert.equal(firstPageResult.pageIntegrityStatus, "ready");
    assert.deepEqual(firstPageResult.pageIssues, []);
    assert.match(firstPageResult.resultDigest, /after:root,limit:1,next:"tx-1"\|page_integrity:0:none\|row_integrity:ready:0:none\|cell_integrity:ready:0:none\|1\|"tx-1"/);
    assert.deepEqual(secondPageResult.page, {
      limit: 1,
      afterRecordId: "tx-1",
      nextAfterRecordId: null
    });
    assert.deepEqual(secondPageResult.rows.map((row) => row.recordId), ["tx-2"]);

    const missingCursorResult = platformStorageKernelDatabaseReadResult({
      catalog: unorderedRecordCatalog,
      tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction,
      columnIds: ["recordId", "member"],
      limit: 1,
      afterRecordId: "tx:missing;cursor"
    });
    assert.equal(missingCursorResult.decision, "allow");
    assert.equal(missingCursorResult.status, "partial");
    assert.equal(missingCursorResult.issueCount, 1);
    assert.deepEqual(missingCursorResult.page, {
      limit: 1,
      afterRecordId: "tx:missing;cursor",
      nextAfterRecordId: null
    });
    assert.equal(missingCursorResult.pageIntegrityStatus, "partial");
    assert.deepEqual(missingCursorResult.pageIssues, [{
      issueType: "missing_after_record",
      issueCount: 1,
      afterRecordId: "tx:missing;cursor",
      availableRecordCount: 2
    }]);
    assert.deepEqual(missingCursorResult.rows, []);
    assert.match(missingCursorResult.resultDigest, /page_integrity:1:missing_after_record:1:no_limit:"tx:missing;cursor":2\|row_integrity:ready:0:none\|cell_integrity:ready:0:none\|0\|empty$/);

    const invalidLimitResult = platformStorageKernelDatabaseReadResult({
      catalog: unorderedRecordCatalog,
      tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction,
      columnIds: ["recordId", "member"],
      limit: 0
    });
    assert.equal(invalidLimitResult.decision, "allow");
    assert.equal(invalidLimitResult.status, "partial");
    assert.equal(invalidLimitResult.issueCount, 1);
    assert.deepEqual(invalidLimitResult.page, {
      nextAfterRecordId: null
    });
    assert.deepEqual(invalidLimitResult.pageIssues, [{
      issueType: "invalid_limit",
      issueCount: 1,
      limit: 0,
      availableRecordCount: 2
    }]);
    assert.deepEqual(invalidLimitResult.rows, []);
    assert.match(invalidLimitResult.resultDigest, /page_integrity:1:invalid_limit:1:0:no_after_record:2\|row_integrity:ready:0:none\|cell_integrity:ready:0:none\|0\|empty$/);

    const providerRelationResult = platformStorageKernelDatabaseReadResult({
      catalog: readyCatalog,
      tableId: PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS_TABLE_ID,
      columnIds: ["id", "member", "provider", "primitive"],
      limit: 1
    });
    const firstProviderRelation = [...readyCatalog.kernel.providerPrimitiveRelations]
      .sort((left, right) => left.id.localeCompare(right.id))[0];
    const differentProvider = PLATFORM_STORAGE_KERNEL.contract.providers.find(
      (provider) => provider !== firstProviderRelation.provider
    );
    assert.ok(differentProvider);

    assert.equal(providerRelationResult.decision, "allow");
    assert.equal(providerRelationResult.recordCount, 1);
    assert.equal(providerRelationResult.rowCount, 1);
    assert.deepEqual(providerRelationResult.orderBy, [{
      columnId: "id",
      direction: "asc",
      unique: true
    }]);
    assert.deepEqual(providerRelationResult.rows[0], {
      recordId: firstProviderRelation.id,
      values: {
        id: firstProviderRelation.id,
        member: firstProviderRelation.member,
        provider: firstProviderRelation.provider,
        primitive: firstProviderRelation.primitive
      }
    });
    assert.equal(providerRelationResult.page.nextAfterRecordId !== null, true);
    assert.equal(providerRelationResult.page.nextAfterRecordId, firstProviderRelation.id);

    const residualPointFilterMissResult = platformStorageKernelDatabaseReadResult({
      catalog: readyCatalog,
      tableId: PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS_TABLE_ID,
      columnIds: ["id", "member", "provider", "primitive"],
      recordId: firstProviderRelation.id,
      filters: [{ columnId: "provider", operator: "equals", value: differentProvider }]
    });

    assert.equal(residualPointFilterMissResult.decision, "allow");
    assert.equal(residualPointFilterMissResult.status, "ready");
    assert.equal(residualPointFilterMissResult.scannedRecordCount, 1);
    assert.equal(residualPointFilterMissResult.matchedRecordCount, 0);
    assert.equal(residualPointFilterMissResult.recordCount, 0);
    assert.equal(residualPointFilterMissResult.rowCount, 0);
    assert.equal(residualPointFilterMissResult.rowIntegrityStatus, "ready");
    assert.deepEqual(residualPointFilterMissResult.rowIssues, []);
    assert.deepEqual(residualPointFilterMissResult.records, []);
    assert.deepEqual(residualPointFilterMissResult.rows, []);

    const duplicateProviderRelationCatalog = platformStorageKernelCatalog({
      kernel: {
        ...PLATFORM_STORAGE_KERNEL,
        providerPrimitiveRelations: [
          firstProviderRelation,
          { ...firstProviderRelation }
        ],
        providerPrimitiveRelationIntegrity: {
          status: "invalid",
          duplicateIds: [firstProviderRelation.id],
          idMismatches: [],
          missingIndexedIds: [],
          orphanMembers: [],
          orphanProviders: [],
          orphanPrimitives: []
        }
      }
    });
    const duplicateProviderRelationResult = platformStorageKernelDatabaseReadResult({
      catalog: duplicateProviderRelationCatalog,
      tableId: PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS_TABLE_ID,
      columnIds: ["id", "member", "provider", "primitive"],
      requireReadyDatabase: false,
      requireReadyTable: false
    });

    assert.equal(duplicateProviderRelationResult.decision, "allow");
    assert.equal(duplicateProviderRelationResult.status, "partial");
    assert.equal(duplicateProviderRelationResult.issueCount, 1);
    assert.equal(duplicateProviderRelationResult.recordCount, 2);
    assert.equal(duplicateProviderRelationResult.rowCount, 2);
    assert.equal(duplicateProviderRelationResult.rowIntegrityStatus, "partial");
    assert.equal(duplicateProviderRelationResult.rowIssueCount, 1);
    assert.equal(duplicateProviderRelationResult.cellIntegrityStatus, "ready");
    assert.equal(duplicateProviderRelationResult.cellIssueCount, 0);
    assert.deepEqual(duplicateProviderRelationResult.rowIssues, [{
      issueType: "duplicate_primary_key",
      issueCount: 1,
      recordId: firstProviderRelation.id,
      primaryKey: "id",
      occurrenceCount: 2
    }]);
    assert.match(
      duplicateProviderRelationResult.resultDigest,
      new RegExp(`row_integrity:partial:1:duplicate_primary_key:1:"${firstProviderRelation.id}":"id":2`)
    );

    const relaxedPartialResult = platformStorageKernelDatabaseReadResult({
      catalog: platformStorageKernelCatalog({
        projectionRecords: {
          dataset_transaction: [{
            tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction,
            recordId: "tx-missing-member",
            provider: "project_resource_files",
            payload: { transactionId: "tx-missing-member" }
          }]
        }
      }),
      tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction,
      columnIds: ["recordId", "member"],
      requireReadyDatabase: false,
      requireReadyTable: false
    });

    assert.equal(relaxedPartialResult.decision, "allow");
    assert.equal(relaxedPartialResult.status, "partial");
    assert.equal(relaxedPartialResult.issueCount, 1);
    assert.equal(relaxedPartialResult.rowIntegrityStatus, "ready");
    assert.equal(relaxedPartialResult.cellIntegrityStatus, "partial");
    assert.equal(relaxedPartialResult.cellIssueCount, 1);
    assert.deepEqual(relaxedPartialResult.cellIssues, [{
      issueType: "missing_required_value",
      issueCount: 1,
      recordId: "tx-missing-member",
      columnId: "member"
    }]);
    assert.match(relaxedPartialResult.resultDigest, /cell_integrity:partial:1:missing_required_value:1:"tx-missing-member":"member":no_expected_type:no_actual_type/);

    const invalidTypeResult = platformStorageKernelDatabaseReadResult({
      catalog: platformStorageKernelCatalog({
        projectionRecords: {
          dataset_transaction: [{
            tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction,
            recordId: "tx-invalid-member-type",
            member: 42,
            provider: "project_resource_files",
            payload: { transactionId: "tx-invalid-member-type" }
          } as never]
        }
      }),
      tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction,
      columnIds: ["recordId", "member"],
      requireReadyDatabase: false,
      requireReadyTable: false
    });

    assert.equal(invalidTypeResult.decision, "allow");
    assert.equal(invalidTypeResult.status, "partial");
    assert.equal(invalidTypeResult.issueCount, 1);
    assert.equal(invalidTypeResult.rowIntegrityStatus, "ready");
    assert.equal(invalidTypeResult.cellIntegrityStatus, "partial");
    assert.deepEqual(invalidTypeResult.cellIssues, [{
      issueType: "invalid_column_type",
      issueCount: 1,
      recordId: "tx-invalid-member-type",
      columnId: "member",
      expectedType: "enum",
      actualType: "number"
    }]);
    assert.match(invalidTypeResult.resultDigest, /cell_integrity:partial:1:invalid_column_type:1:"tx-invalid-member-type":"member":"enum":"number"/);

    const invalidEnumResult = platformStorageKernelDatabaseReadResult({
      catalog: platformStorageKernelCatalog({
        projectionRecords: {
          dataset_transaction: [{
            tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction,
            recordId: "tx-invalid-member-domain",
            member: "mirror:bad;value",
            provider: "project_resource_files",
            payload: { transactionId: "tx-invalid-member-domain" }
          } as never]
        }
      }),
      tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction,
      columnIds: ["recordId", "member"],
      requireReadyDatabase: false,
      requireReadyTable: false
    });

    assert.equal(invalidEnumResult.decision, "allow");
    assert.equal(invalidEnumResult.status, "partial");
    assert.equal(invalidEnumResult.readContract.status, "partial_result");
    assert.deepEqual(invalidEnumResult.readContract.issueTypes, ["invalid_enum_value"]);
    assert.deepEqual(invalidEnumResult.readContract.integrity.cell, { status: "partial", issueCount: 1 });
    assert.deepEqual(invalidEnumResult.cellIssues, [{
      issueType: "invalid_enum_value",
      issueCount: 1,
      recordId: "tx-invalid-member-domain",
      columnId: "member",
      expectedType: "enum",
      actualType: "string",
      allowedValues: ["dataset"],
      actualValue: "mirror:bad;value"
    }]);
    assert.equal(invalidEnumResult.cellIntegrityStatus, "partial");
    assert.match(invalidEnumResult.resultDigest, /cell_integrity:partial:1:invalid_enum_value:1:"tx-invalid-member-domain":"member":"enum":"string":\["dataset"\]:"mirror:bad;value"/);

    const blockedResult = platformStorageKernelDatabaseReadResult({
      catalog: readyCatalog,
      tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction,
      columnIds: ["missingColumn"]
    });

    assert.equal(blockedResult.decision, "block");
    assert.equal(blockedResult.status, "partial");
    assert.equal(blockedResult.issueCount, 1);
    assert.equal(blockedResult.readContract.status, "blocked_plan");
    assert.deepEqual(blockedResult.readContract.issueTypes, ["missing_column"]);
    assertReadContractDigestClosure(blockedResult);
    assert.deepEqual(blockedResult.readContract.planning.actionIssueTypes, ["missing_column"]);
    assert.deepEqual(blockedResult.readContract.integrity.plan, { status: "partial", issueCount: 1 });
    assert.equal(blockedResult.plan.decision, "block");
    assert.deepEqual(blockedResult.readContract.scope, {
      databaseId: blockedResult.plan.databaseId,
      databaseVersion: blockedResult.plan.databaseVersion,
      tableId: blockedResult.tableId,
      schemaId: blockedResult.plan.schemaId,
      schemaDigest: blockedResult.plan.schemaDigest,
      requestedColumnIds: ["missingColumn"],
      availableColumnIds: [],
      missingColumnIds: ["missingColumn"],
      duplicateColumnIds: [],
      recordAccessMode: "table_scan",
      recordAccessIndexIds: [],
      filters: [],
      missingFilterColumnIds: [],
      filterIndexStatus: "none",
      filterIndexIds: [],
      readableColumnIds: [],
      page: { nextAfterRecordId: null },
      scannedRecordCount: 0,
      matchedRecordCount: 0,
      recordCount: 0,
      rowCount: 0,
      digest: blockedResult.readContract.scope.digest
    });
    assert.deepEqual(blockedResult.orderBy, []);
    assert.equal(blockedResult.columnCount, 0);
    assert.deepEqual(blockedResult.columns, []);
    assert.equal(blockedResult.resultDigest, [
      "platform_storage_kernel.database.read_result",
      blockedResult.plan.contract.digest,
      blockedResult.plan.databaseId,
      blockedResult.plan.databaseVersion,
      blockedResult.tableId,
      blockedResult.plan.schemaDigest,
      "no_columns",
      "after:root,limit:all,next:none",
      "page_integrity:0:none",
      "row_integrity:ready:0:none",
      "cell_integrity:ready:0:none",
      0,
      "empty"
    ].join("|"));
    assert.deepEqual(blockedResult.records, []);
    assert.deepEqual(blockedResult.rows, []);
    assert.equal(blockedResult.pageIntegrityStatus, "ready");
    assert.equal(blockedResult.pageIssueCount, 0);
    assert.deepEqual(blockedResult.pageIssues, []);
    assert.equal(blockedResult.rowIntegrityStatus, "ready");
    assert.equal(blockedResult.rowIssueCount, 0);
    assert.deepEqual(blockedResult.rowIssues, []);
    assert.equal(blockedResult.cellIntegrityStatus, "ready");
    assert.equal(blockedResult.cellIssueCount, 0);
    assert.deepEqual(blockedResult.cellIssues, []);
    assert.equal(blockedResult.recordCount, 0);
    assert.equal(blockedResult.rowCount, 0);
    assert.deepEqual(blockedResult.plan.issues, [{
      issueType: "missing_column",
      issueCount: 1,
      tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction,
      columnId: "missingColumn"
    }]);
  });
});

function assertReadContractDigestClosure(result: ReturnType<typeof platformStorageKernelDatabaseReadResult>) {
  assert.equal(result.readContract.resultDigest, result.resultDigest);
  assert.ok(result.readContract.digest.includes(result.plan.contract.digest));
  assert.ok(result.readContract.digest.includes(result.resultDigest));
  assert.ok(result.readContract.digest.includes(result.plan.planDigest));
  assert.ok(result.readContract.digest.includes(result.plan.contract.scope.digest));
  assert.ok(result.readContract.digest.includes(result.plan.contract.governance.digest));
  assert.ok(result.readContract.digest.includes(result.plan.contract.recommendedAction.digest));
  assert.ok(result.readContract.digest.includes(result.readContract.planning.digest));
  assert.ok(result.readContract.digest.includes(result.readContract.scope.digest));
  assert.ok(result.readContract.digest.includes(result.readContract.integrity.digest));
}
