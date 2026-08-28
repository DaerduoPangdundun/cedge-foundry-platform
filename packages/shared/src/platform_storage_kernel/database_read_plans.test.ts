import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS
} from "../platform_dataset_kernel.js";
import {
  platformStorageKernelCatalog,
  PLATFORM_STORAGE_KERNEL_PRIMITIVE_PROJECTION_INTEGRITY_TABLE_ID,
  platformStorageKernelDatabaseRelationGraphBaseline,
  platformStorageKernelDatabaseSchemaBaseline,
  platformStorageKernelDatabaseReadPlan,
  platformStorageKernelDatabaseReadResult
} from "../platform_storage_kernel.js";

describe("platform storage kernel database read plans", () => {
  it("plans governed database reads before record access", () => {
    const readyCatalog = platformStorageKernelCatalog();
    const readyPlan = platformStorageKernelDatabaseReadPlan({
      catalog: readyCatalog,
      tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction,
      columnIds: ["recordId", "member"],
      recordId: "tx-1"
    });

    assert.equal(readyPlan.decision, "allow");
    assert.equal(readyPlan.status, "ready");
    assert.equal(readyPlan.recommendedAction, "serve_current_view");
    assert.equal(readyPlan.contract.recommendedAction.action, readyPlan.recommendedAction);
    assert.deepEqual(readyPlan.contract.recommendedAction.issueTypes, []);
    assert.ok(readyPlan.contract.recommendedAction.digest.includes(readyPlan.id));
    assert.ok(readyPlan.contract.recommendedAction.digest.includes(readyPlan.planDigest));
    assert.match(readyPlan.contract.recommendedAction.digest, /read_action\|.*\|allow\|serve_current_view\|no_action_issues\|.*\|none$/);
    assert.match(readyPlan.planDigest, /action:serve_current_view/);
    assert.match(readyPlan.planDigest, /issues:none$/);
    assert.equal(readyPlan.contract.governance.status, "ready");
    assert.deepEqual(readyPlan.contract.governance.issueTypes, []);
    assert.match(readyPlan.contract.governance.digest, /read_governance\|.*\|ready\|no_governance_issues\|ready:0\|current:ready:0\|current:ready:0\|no_cycles$/);
    assert.ok(readyPlan.contract.digest.includes(readyPlan.planDigest));
    assert.ok(readyPlan.contract.digest.includes(readyPlan.contract.scope.digest));
    assert.ok(readyPlan.contract.digest.includes(readyPlan.contract.governance.digest));
    assert.ok(readyPlan.contract.digest.includes(readyPlan.contract.recommendedAction.digest));
    assert.deepEqual(readyPlan.contract.scope, {
      databaseId: readyPlan.databaseId,
      databaseVersion: readyPlan.databaseVersion,
      tableId: readyPlan.tableId,
      recordId: "tx-1",
      schemaId: readyPlan.schemaId,
      schemaDigest: readyPlan.schemaDigest,
      requestedColumnIds: ["recordId", "member"],
      availableColumnIds: ["recordId", "member"],
      missingColumnIds: [],
      duplicateColumnIds: [],
      recordAccessMode: "point_lookup",
      recordAccessIndexIds: [`${PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction}.index.primary_key`],
      filters: [],
      missingFilterColumnIds: [],
      filterIndexStatus: "none",
      filterIndexIds: [],
      readableColumnIds: ["recordId", "member"],
      digest: readyPlan.contract.scope.digest
    });
    assert.match(readyPlan.contract.scope.digest, /read_scope\|.*\|requested:recordId,member\|available:recordId,member\|missing:none\|duplicate:none\|record_access:point_lookup:.*\.index\.primary_key\|filters:none\|missing_filters:none\|filter_index:none:none\|readable:recordId,member$/);
    assert.equal(readyPlan.tableStatus, "ready");
    assert.deepEqual(readyPlan.requestedColumnIds, ["recordId", "member"]);
    assert.deepEqual(readyPlan.availableColumnIds, ["recordId", "member"]);
    assert.deepEqual(readyPlan.missingColumnIds, []);
    assert.deepEqual(readyPlan.duplicateColumnIds, []);
    assert.equal(readyPlan.recordAccessMode, "point_lookup");
    assert.deepEqual(readyPlan.recordAccessIndexIds, [`${PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction}.index.primary_key`]);
    assert.deepEqual(readyPlan.readableColumnIds, ["recordId", "member"]);
    assert.equal(readyPlan.constraintIntegrityStatus, "ready");
    assert.equal(readyPlan.constraintIntegrityIssueCount, 0);
    assert.equal(readyPlan.schemaDriftStatus, "ready");
    assert.equal(readyPlan.schemaDriftIssueCount, 0);
    assert.deepEqual(readyPlan.schemaDriftSchemaIds, []);
    assert.equal(readyPlan.relationGraphDriftStatus, "ready");
    assert.equal(readyPlan.relationGraphDriftIssueCount, 0);
    assert.equal(readyPlan.dependencyCycleCount, 0);
    assert.deepEqual(readyPlan.issues, []);

    const emptyRecordIdPlan = platformStorageKernelDatabaseReadPlan({
      catalog: readyCatalog,
      tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction,
      columnIds: ["recordId", "member"],
      recordId: ""
    });

    assert.equal(emptyRecordIdPlan.decision, "allow");
    assert.equal(emptyRecordIdPlan.recordId, "");
    assert.equal(emptyRecordIdPlan.contract.scope.recordId, "");
    assert.equal(emptyRecordIdPlan.recordAccessMode, "point_lookup");
    assert.deepEqual(emptyRecordIdPlan.recordAccessIndexIds, [`${PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction}.index.primary_key`]);
    assert.match(emptyRecordIdPlan.planDigest, /\|platform_storage_kernel\.primitive\.dataset_transaction\|\|/);
    assert.match(emptyRecordIdPlan.contract.scope.digest, /\|platform_storage_kernel\.primitive\.dataset_transaction\|\|/);

    const missingColumnPlan = platformStorageKernelDatabaseReadPlan({
      catalog: readyCatalog,
      tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction,
      columnIds: ["recordId", "missing:column;id"]
    });

    assert.equal(missingColumnPlan.decision, "block");
    assert.equal(missingColumnPlan.recommendedAction, "repair_projection");
    assert.equal(missingColumnPlan.contract.recommendedAction.action, missingColumnPlan.recommendedAction);
    assert.deepEqual(missingColumnPlan.contract.recommendedAction.issueTypes, ["missing_column"]);
    assert.ok(missingColumnPlan.contract.recommendedAction.digest.includes(missingColumnPlan.id));
    assert.ok(missingColumnPlan.contract.recommendedAction.digest.includes(missingColumnPlan.planDigest));
    assert.match(missingColumnPlan.contract.recommendedAction.digest, /block\|repair_projection\|missing_column/);
    assert.match(missingColumnPlan.contract.recommendedAction.digest, /missing_column:1/);
    assert.match(missingColumnPlan.planDigest, /missing:missing:column;id/);
    assert.match(missingColumnPlan.planDigest, /issues:missing_column:1:".*dataset_transaction":"missing:column;id"/);
    assert.deepEqual(missingColumnPlan.readableColumnIds, []);
    assert.deepEqual(missingColumnPlan.availableColumnIds, ["recordId"]);
    assert.deepEqual(missingColumnPlan.missingColumnIds, ["missing:column;id"]);
    assert.deepEqual(missingColumnPlan.duplicateColumnIds, []);
    assert.deepEqual(missingColumnPlan.issues, [{
      issueType: "missing_column",
      issueCount: 1,
      tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction,
      columnId: "missing:column;id"
    }]);

    const filteredPlan = platformStorageKernelDatabaseReadPlan({
      catalog: readyCatalog,
      tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction,
      columnIds: ["recordId", "member"],
      filters: [{ columnId: "recordId", operator: "equals", value: "tx-1" }]
    });

    assert.equal(filteredPlan.decision, "allow");
    assert.equal(filteredPlan.recommendedAction, "serve_current_view");
    assert.deepEqual(filteredPlan.filters, [{ columnId: "recordId", operator: "equals", value: "tx-1" }]);
    assert.deepEqual(filteredPlan.filterColumnIds, ["recordId"]);
    assert.deepEqual(filteredPlan.missingFilterColumnIds, []);
    assert.equal(filteredPlan.filterIndexStatus, "indexed");
    assert.deepEqual(filteredPlan.filterIndexIds, [`${PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction}.index.primary_key`]);
    assert.equal(filteredPlan.recordAccessMode, "point_lookup");
    assert.deepEqual(filteredPlan.recordAccessIndexIds, [`${PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction}.index.primary_key`]);
    assert.deepEqual(filteredPlan.contract.scope.filters, filteredPlan.filters);
    assert.deepEqual(filteredPlan.contract.scope.missingFilterColumnIds, []);
    assert.equal(filteredPlan.contract.scope.recordAccessMode, "point_lookup");
    assert.deepEqual(filteredPlan.contract.scope.recordAccessIndexIds, filteredPlan.recordAccessIndexIds);
    assert.equal(filteredPlan.contract.scope.filterIndexStatus, "indexed");
    assert.deepEqual(filteredPlan.contract.scope.filterIndexIds, filteredPlan.filterIndexIds);
    assert.match(filteredPlan.planDigest, /filters:recordId:equals:"tx-1"/);
    assert.match(filteredPlan.contract.scope.digest, /record_access:point_lookup:.*\.index\.primary_key\|filters:recordId:equals:"tx-1"\|missing_filters:none\|filter_index:indexed:.*\.index\.primary_key\|readable:recordId,member$/);

    const delimitedFilterPlan = platformStorageKernelDatabaseReadPlan({
      catalog: readyCatalog,
      tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction,
      columnIds: ["recordId", "member"],
      filters: [{ columnId: "recordId", operator: "equals", value: "tx:1;member:dataset" }]
    });

    assert.match(delimitedFilterPlan.planDigest, /filters:recordId:equals:"tx:1;member:dataset"/);

    const scanFilteredPlan = platformStorageKernelDatabaseReadPlan({
      catalog: readyCatalog,
      tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction,
      columnIds: ["recordId", "member"],
      filters: [{ columnId: "member", operator: "equals", value: "dataset" }]
    });

    assert.equal(scanFilteredPlan.decision, "allow");
    assert.equal(scanFilteredPlan.filterIndexStatus, "scan");
    assert.deepEqual(scanFilteredPlan.filterIndexIds, []);
    assert.match(scanFilteredPlan.planDigest, /filter_index:scan:none/);

    const residualPointFilterPlan = platformStorageKernelDatabaseReadPlan({
      catalog: readyCatalog,
      tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction,
      columnIds: ["recordId", "member"],
      recordId: "tx-1",
      filters: [{ columnId: "member", operator: "equals", value: "dataset" }]
    });

    assert.equal(residualPointFilterPlan.decision, "allow");
    assert.equal(residualPointFilterPlan.recordAccessMode, "point_lookup");
    assert.equal(residualPointFilterPlan.filterIndexStatus, "residual");
    assert.deepEqual(residualPointFilterPlan.filterIndexIds, []);
    assert.match(residualPointFilterPlan.planDigest, /record_access:point_lookup:.*\.index\.primary_key\|filters:member:equals:"dataset"\|missing_filters:none\|filter_index:residual:none/);
    assert.match(residualPointFilterPlan.contract.scope.digest, /filter_index:residual:none/);

    const orderedMultiFilterPlan = platformStorageKernelDatabaseReadPlan({
      catalog: readyCatalog,
      tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction,
      columnIds: ["recordId", "member"],
      filters: [
        { columnId: "member", operator: "equals", value: "dataset" },
        { columnId: "recordId", operator: "equals", value: "tx-1" }
      ]
    });
    const reversedMultiFilterPlan = platformStorageKernelDatabaseReadPlan({
      catalog: readyCatalog,
      tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction,
      columnIds: ["recordId", "member"],
      filters: [
        { columnId: "recordId", operator: "equals", value: "tx-1" },
        { columnId: "member", operator: "equals", value: "dataset" }
      ]
    });

    assert.equal(orderedMultiFilterPlan.planDigest, reversedMultiFilterPlan.planDigest);
    assert.equal(orderedMultiFilterPlan.contract.scope.digest, reversedMultiFilterPlan.contract.scope.digest);
    assert.match(orderedMultiFilterPlan.planDigest, /filters:member:equals:"dataset";recordId:equals:"tx-1"/);

    const missingFilterPlan = platformStorageKernelDatabaseReadPlan({
      catalog: readyCatalog,
      tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction,
      columnIds: ["recordId", "member"],
      filters: [{ columnId: "missingFilter", operator: "equals", value: "x" }]
    });

    assert.equal(missingFilterPlan.decision, "block");
    assert.equal(missingFilterPlan.recommendedAction, "repair_projection");
    assert.deepEqual(missingFilterPlan.filterColumnIds, ["missingFilter"]);
    assert.deepEqual(missingFilterPlan.missingFilterColumnIds, ["missingFilter"]);
    assert.deepEqual(missingFilterPlan.readableColumnIds, []);
    assert.deepEqual(missingFilterPlan.contract.recommendedAction.issueTypes, ["missing_filter_column"]);
    assert.match(missingFilterPlan.planDigest, /missing_filters:missingFilter/);
    assert.deepEqual(missingFilterPlan.issues, [{
      issueType: "missing_filter_column",
      issueCount: 1,
      tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction,
      columnId: "missingFilter"
    }]);

    const invalidFilterColumnTypePlan = platformStorageKernelDatabaseReadPlan({
      catalog: readyCatalog,
      tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction,
      columnIds: ["recordId", "member"],
      filters: [{ columnId: "payload", operator: "equals", value: "anything" }]
    });

    assert.equal(invalidFilterColumnTypePlan.decision, "block");
    assert.equal(invalidFilterColumnTypePlan.recommendedAction, "repair_projection");
    assert.deepEqual(invalidFilterColumnTypePlan.contract.recommendedAction.issueTypes, ["invalid_filter_column_type"]);
    assert.match(invalidFilterColumnTypePlan.planDigest, /issues:invalid_filter_column_type:1/);
    assert.deepEqual(invalidFilterColumnTypePlan.issues, [{
      issueType: "invalid_filter_column_type",
      issueCount: 1,
      tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction,
      columnId: "payload"
    }]);

    const invalidFilterOperatorPlan = platformStorageKernelDatabaseReadPlan({
      catalog: readyCatalog,
      tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction,
      columnIds: ["recordId", "member"],
      filters: [{ columnId: "recordId", operator: "contains", value: "tx" } as never]
    });

    assert.equal(invalidFilterOperatorPlan.decision, "block");
    assert.equal(invalidFilterOperatorPlan.recommendedAction, "repair_projection");
    assert.deepEqual(invalidFilterOperatorPlan.contract.recommendedAction.issueTypes, ["invalid_filter_operator"]);
    assert.match(invalidFilterOperatorPlan.planDigest, /issues:invalid_filter_operator:1/);
    assert.deepEqual(invalidFilterOperatorPlan.issues, [{
      issueType: "invalid_filter_operator",
      issueCount: 1,
      tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction,
      columnId: "recordId"
    }]);

    const invalidFilterValuePlan = platformStorageKernelDatabaseReadPlan({
      catalog: readyCatalog,
      tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction,
      columnIds: ["recordId", "member"],
      filters: [{ columnId: "recordId", operator: "equals", value: 42 } as never]
    });

    assert.equal(invalidFilterValuePlan.decision, "block");
    assert.equal(invalidFilterValuePlan.recommendedAction, "repair_projection");
    assert.deepEqual(invalidFilterValuePlan.contract.recommendedAction.issueTypes, ["invalid_filter_value"]);
    assert.match(invalidFilterValuePlan.planDigest, /issues:invalid_filter_value:1/);
    assert.deepEqual(invalidFilterValuePlan.issues, [{
      issueType: "invalid_filter_value",
      issueCount: 1,
      tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction,
      columnId: "recordId"
    }]);

    const invalidFilterEnumValuePlan = platformStorageKernelDatabaseReadPlan({
      catalog: readyCatalog,
      tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction,
      columnIds: ["recordId", "member"],
      filters: [{ columnId: "member", operator: "equals", value: "mirror" }]
    });

    assert.equal(invalidFilterEnumValuePlan.decision, "block");
    assert.equal(invalidFilterEnumValuePlan.recommendedAction, "repair_projection");
    assert.deepEqual(invalidFilterEnumValuePlan.contract.recommendedAction.issueTypes, ["invalid_filter_enum_value"]);
    assert.match(invalidFilterEnumValuePlan.planDigest, /issues:invalid_filter_enum_value:1/);
    assert.deepEqual(invalidFilterEnumValuePlan.issues, [{
      issueType: "invalid_filter_enum_value",
      issueCount: 1,
      tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction,
      columnId: "member"
    }]);

    const duplicateFilterPlan = platformStorageKernelDatabaseReadPlan({
      catalog: readyCatalog,
      tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction,
      columnIds: ["recordId", "member"],
      filters: [
        { columnId: "recordId", operator: "equals", value: "tx-1" },
        { columnId: "recordId", operator: "equals", value: "tx-2" }
      ]
    });

    assert.equal(duplicateFilterPlan.decision, "block");
    assert.equal(duplicateFilterPlan.recommendedAction, "repair_projection");
    assert.deepEqual(duplicateFilterPlan.contract.recommendedAction.issueTypes, ["duplicate_filter_column"]);
    assert.equal(duplicateFilterPlan.filterIndexStatus, "indexed");
    assert.deepEqual(duplicateFilterPlan.filterIndexIds, [`${PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction}.index.primary_key`]);
    assert.match(duplicateFilterPlan.planDigest, /issues:duplicate_filter_column:1/);
    assert.deepEqual(duplicateFilterPlan.issues, [{
      issueType: "duplicate_filter_column",
      issueCount: 1,
      tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction,
      columnId: "recordId"
    }]);

    const pointReadFilterConflictPlan = platformStorageKernelDatabaseReadPlan({
      catalog: readyCatalog,
      tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction,
      columnIds: ["recordId", "member"],
      recordId: "tx-1",
      filters: [{ columnId: "recordId", operator: "equals", value: "tx-2" }]
    });

    assert.equal(pointReadFilterConflictPlan.decision, "block");
    assert.equal(pointReadFilterConflictPlan.recommendedAction, "repair_projection");
    assert.deepEqual(pointReadFilterConflictPlan.contract.recommendedAction.issueTypes, ["point_read_filter_conflict"]);
    assert.match(pointReadFilterConflictPlan.planDigest, /issues:point_read_filter_conflict:1/);
    assert.deepEqual(pointReadFilterConflictPlan.issues, [{
      issueType: "point_read_filter_conflict",
      issueCount: 1,
      tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction,
      columnId: "recordId"
    }]);

    const duplicateColumnPlan = platformStorageKernelDatabaseReadPlan({
      catalog: readyCatalog,
      tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction,
      columnIds: ["recordId", "member", "member"]
    });

    assert.equal(duplicateColumnPlan.decision, "block");
    assert.equal(duplicateColumnPlan.recommendedAction, "repair_projection");
    assert.deepEqual(duplicateColumnPlan.requestedColumnIds, ["recordId", "member", "member"]);
    assert.deepEqual(duplicateColumnPlan.availableColumnIds, ["recordId", "member", "member"]);
    assert.deepEqual(duplicateColumnPlan.missingColumnIds, []);
    assert.deepEqual(duplicateColumnPlan.duplicateColumnIds, ["member"]);
    assert.deepEqual(duplicateColumnPlan.readableColumnIds, []);
    assert.match(duplicateColumnPlan.planDigest, /duplicate:member/);
    assert.match(duplicateColumnPlan.planDigest, /issues:duplicate_column:1/);
    assert.deepEqual(duplicateColumnPlan.issues, [{
      issueType: "duplicate_column",
      issueCount: 1,
      tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction,
      columnId: "member"
    }]);

    const emptyProjectionPlan = platformStorageKernelDatabaseReadPlan({
      catalog: readyCatalog,
      tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction,
      columnIds: []
    });

    assert.equal(emptyProjectionPlan.decision, "block");
    assert.equal(emptyProjectionPlan.recommendedAction, "repair_projection");
    assert.deepEqual(emptyProjectionPlan.requestedColumnIds, []);
    assert.deepEqual(emptyProjectionPlan.availableColumnIds, []);
    assert.deepEqual(emptyProjectionPlan.missingColumnIds, []);
    assert.deepEqual(emptyProjectionPlan.duplicateColumnIds, []);
    assert.deepEqual(emptyProjectionPlan.readableColumnIds, []);
    assert.match(emptyProjectionPlan.planDigest, /requested:none/);
    assert.match(emptyProjectionPlan.planDigest, /issues:empty_projection:1/);
    assert.deepEqual(emptyProjectionPlan.issues, [{
      issueType: "empty_projection",
      issueCount: 1,
      tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction
    }]);

    const schemaBaseline = platformStorageKernelDatabaseSchemaBaseline({ catalog: readyCatalog });
    const driftedSchemaBaseline = {
      ...schemaBaseline,
      schemaDigest: `${schemaBaseline.schemaDigest}.changed`,
      schemas: schemaBaseline.schemas.map((schema, index) =>
        index === 0 ? { ...schema, schemaDigest: `${schema.schemaDigest}.changed` } : schema
      )
    };
    const schemaDriftPlan = platformStorageKernelDatabaseReadPlan({
      catalog: readyCatalog,
      tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction,
      columnIds: ["recordId", "member"],
      expectedSchemaBaseline: driftedSchemaBaseline
    });

    assert.equal(schemaDriftPlan.decision, "block");
    assert.equal(schemaDriftPlan.status, "partial");
    assert.equal(schemaDriftPlan.recommendedAction, "repair_governance");
    assert.equal(schemaDriftPlan.contract.recommendedAction.action, schemaDriftPlan.recommendedAction);
    assert.deepEqual(schemaDriftPlan.contract.recommendedAction.issueTypes, ["schema_drift"]);
    assert.match(schemaDriftPlan.contract.recommendedAction.digest, /block\|repair_governance\|schema_drift/);
    assert.match(schemaDriftPlan.contract.recommendedAction.digest, /schema_drift:1/);
    assert.notEqual(schemaDriftPlan.planDigest, readyPlan.planDigest);
    assert.ok(schemaDriftPlan.planDigest.includes(`schema:${schemaDriftPlan.schemaBaselineDigest}`));
    assert.match(schemaDriftPlan.planDigest, /issues:schema_drift:1/);
    assert.equal(schemaDriftPlan.schemaDriftStatus, "partial");
    assert.equal(schemaDriftPlan.schemaDriftIssueCount, 1);
    assert.deepEqual(schemaDriftPlan.schemaDriftSchemaIds, [driftedSchemaBaseline.schemas[0].schemaId]);
    assert.equal(schemaDriftPlan.schemaBaselineId, driftedSchemaBaseline.id);
    assert.equal(schemaDriftPlan.schemaBaselineDigest, driftedSchemaBaseline.schemaDigest);
    assert.equal(schemaDriftPlan.contract.governance.status, "partial");
    assert.deepEqual(schemaDriftPlan.contract.governance.issueTypes, ["schema_drift"]);
    assert.match(schemaDriftPlan.contract.governance.digest, /read_governance\|.*\|partial\|schema_drift/);
    assert.match(schemaDriftPlan.contract.governance.digest, /schema_drift/);
    assert.match(schemaDriftPlan.contract.governance.digest, /schema.*partial:1/);
    assert.deepEqual(schemaDriftPlan.issues, [{
      issueType: "schema_drift",
      issueCount: 1,
      status: "partial",
      schemaIds: [driftedSchemaBaseline.schemas[0].schemaId]
    }]);

    const schemaDriftResult = platformStorageKernelDatabaseReadResult({
      catalog: readyCatalog,
      tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction,
      columnIds: ["recordId", "member"],
      expectedSchemaBaseline: driftedSchemaBaseline
    });

    assert.equal(schemaDriftResult.decision, "block");
    assert.equal(schemaDriftResult.status, "partial");
    assert.equal(schemaDriftResult.issueCount, 1);
    assert.equal(schemaDriftResult.readContract.status, "blocked_plan");
    assert.deepEqual(schemaDriftResult.readContract.issueTypes, ["schema_drift"]);
    assertReadContractDigestClosure(schemaDriftResult);
    assert.deepEqual(schemaDriftResult.readContract.planning, {
      decision: "block",
      recommendedAction: "repair_governance",
      planDigest: schemaDriftResult.plan.planDigest,
      planContractDigest: schemaDriftResult.plan.contract.digest,
      scopeContractDigest: schemaDriftResult.plan.contract.scope.digest,
      governanceContractDigest: schemaDriftResult.plan.contract.governance.digest,
      actionContractDigest: schemaDriftResult.plan.contract.recommendedAction.digest,
      governanceStatus: "partial",
      governanceIssueTypes: ["schema_drift"],
      actionIssueTypes: ["schema_drift"],
      digest: schemaDriftResult.readContract.planning.digest
    });
    assert.equal(schemaDriftResult.readContract.scope.tableId, schemaDriftResult.tableId);
    assert.deepEqual(schemaDriftResult.readContract.scope.readableColumnIds, []);
    assert.equal(schemaDriftResult.readContract.scope.rowCount, 0);
    assert.deepEqual(schemaDriftResult.readContract.integrity, {
      issueCount: 1,
      plan: { status: "partial", issueCount: 1 },
      page: { status: "ready", issueCount: 0 },
      row: { status: "ready", issueCount: 0 },
      cell: { status: "ready", issueCount: 0 },
      digest: schemaDriftResult.readContract.integrity.digest
    });
    assert.match(schemaDriftResult.readContract.digest, /blocked_plan\|schema_drift\|issues:1,plan:partial:1,page:ready:0,row:ready:0,cell:ready:0$/);
    assert.deepEqual(schemaDriftResult.records, []);
    assert.deepEqual(schemaDriftResult.rows, []);

    const relationGraphBaseline = platformStorageKernelDatabaseRelationGraphBaseline({ catalog: readyCatalog });
    const driftedRelationGraphBaseline = {
      ...relationGraphBaseline,
      relationGraphDigest: `${relationGraphBaseline.relationGraphDigest}.changed`
    };
    const relationGraphDriftPlan = platformStorageKernelDatabaseReadPlan({
      catalog: readyCatalog,
      tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction,
      columnIds: ["recordId", "member"],
      expectedRelationGraphBaseline: driftedRelationGraphBaseline
    });

    assert.equal(relationGraphDriftPlan.decision, "block");
    assert.equal(relationGraphDriftPlan.status, "partial");
    assert.equal(relationGraphDriftPlan.recommendedAction, "repair_governance");
    assert.notEqual(relationGraphDriftPlan.planDigest, readyPlan.planDigest);
    assert.ok(relationGraphDriftPlan.planDigest.includes(`relation:${relationGraphDriftPlan.relationGraphBaselineDigest}`));
    assert.match(relationGraphDriftPlan.planDigest, /issues:relation_graph_drift:1/);
    assert.equal(relationGraphDriftPlan.relationGraphDriftStatus, "partial");
    assert.equal(relationGraphDriftPlan.relationGraphDriftIssueCount, 1);
    assert.equal(relationGraphDriftPlan.relationGraphBaselineId, driftedRelationGraphBaseline.id);
    assert.equal(relationGraphDriftPlan.relationGraphBaselineDigest, driftedRelationGraphBaseline.relationGraphDigest);
    assert.equal(relationGraphDriftPlan.contract.governance.status, "partial");
    assert.deepEqual(relationGraphDriftPlan.contract.governance.issueTypes, ["relation_graph_drift"]);
    assert.match(relationGraphDriftPlan.contract.governance.digest, /read_governance\|.*\|partial\|relation_graph_drift/);
    assert.match(relationGraphDriftPlan.contract.governance.digest, /relation_graph_drift/);
    assert.match(relationGraphDriftPlan.contract.governance.digest, /relation.*partial:1/);
    assert.deepEqual(relationGraphDriftPlan.issues, [{
      issueType: "relation_graph_drift",
      issueCount: 1,
      status: "partial"
    }]);

    const relationGraphDriftResult = platformStorageKernelDatabaseReadResult({
      catalog: readyCatalog,
      tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction,
      columnIds: ["recordId", "member"],
      expectedRelationGraphBaseline: driftedRelationGraphBaseline
    });

    assert.equal(relationGraphDriftResult.decision, "block");
    assert.equal(relationGraphDriftResult.status, "partial");
    assert.equal(relationGraphDriftResult.issueCount, 1);
    assert.deepEqual(relationGraphDriftResult.records, []);
    assert.deepEqual(relationGraphDriftResult.rows, []);

    const partialCatalog = platformStorageKernelCatalog({
      projectionRecords: {
        dataset_transaction: [{
          tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction,
          recordId: "missing-required-columns"
        }]
      }
    });
    const partialPlan = platformStorageKernelDatabaseReadPlan({
      catalog: partialCatalog,
      tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction,
      columnIds: ["recordId"]
    });

    assert.equal(partialPlan.decision, "block");
    assert.equal(partialPlan.status, "partial");
    assert.equal(partialPlan.recommendedAction, "refresh_materialization");
    assert.equal(partialPlan.constraintIntegrityStatus, "ready");
    assert.deepEqual(partialPlan.issues, [{
      issueType: "database_not_ready",
      issueCount: 1,
      status: "partial"
    }]);

    const projectionIssueResult = platformStorageKernelDatabaseReadResult({
      catalog: partialCatalog,
      tableId: PLATFORM_STORAGE_KERNEL_PRIMITIVE_PROJECTION_INTEGRITY_TABLE_ID,
      columnIds: ["issueId", "primitive", "tableId", "recordId", "issueType"],
      requireReadyDatabase: false,
      requireReadyTable: false
    });
    const firstProjectionIssue = [...partialCatalog.projectionIntegrity.issues]
      .sort((left, right) => left.issueId.localeCompare(right.issueId))[0];

    assert.equal(projectionIssueResult.decision, "allow");
    assert.equal(projectionIssueResult.status, "ready");
    assert.equal(projectionIssueResult.recordCount, partialCatalog.projectionIntegrity.issueCount);
    assert.equal(projectionIssueResult.rowCount, partialCatalog.projectionIntegrity.issueCount);
    assert.deepEqual(projectionIssueResult.orderBy, [{
      columnId: "issueId",
      direction: "asc",
      unique: true
    }]);
    assert.deepEqual(projectionIssueResult.rows[0], {
      recordId: firstProjectionIssue.issueId,
      values: {
        issueId: firstProjectionIssue.issueId,
        primitive: firstProjectionIssue.primitive,
        tableId: firstProjectionIssue.tableId,
        recordId: firstProjectionIssue.recordId,
        issueType: firstProjectionIssue.issueType
      }
    });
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
