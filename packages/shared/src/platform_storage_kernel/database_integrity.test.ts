import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATION_INDEX_TABLE_ID,
  PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS_TABLE_ID
} from "../platform_storage_kernel.js";
import {
  platformStorageKernelDatabaseConstraintIntegrityAuditFromTables
} from "../platform_storage_kernel_database_assembly.js";
import {
  platformStorageKernelDatabaseTableSchema
} from "../platform_storage_kernel_database_schema.js";

describe("platform storage kernel database integrity", () => {
  it("audits StorageKernel database foreign-key target integrity", () => {
    const relationTable = platformStorageKernelDatabaseTableSchema({
      id: PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS_TABLE_ID,
      tableKind: "system",
      source: "provider_primitive_relations",
      primaryKey: "id",
      columns: [{ id: "id", type: "string", required: true }],
      rowCount: 0,
      status: "ready"
    });
    const relationIndexTable = platformStorageKernelDatabaseTableSchema({
      id: PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATION_INDEX_TABLE_ID,
      tableKind: "system",
      source: "provider_primitive_relation_index",
      primaryKey: "id",
      columns: [
        { id: "id", type: "string", required: true },
        { id: "relationId", type: "string", required: true }
      ],
      foreignKeys: [{
        id: "relationId",
        columnIds: ["relationId"],
        referencedTableId: PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS_TABLE_ID,
        referencedColumnIds: ["missingId"]
      }],
      rowCount: 0,
      status: "ready"
    });

    assert.deepEqual(platformStorageKernelDatabaseConstraintIntegrityAuditFromTables([
      relationTable,
      relationIndexTable
    ]), {
      status: "partial",
      constraintCount: 3,
      issueCount: 1,
      missingTableCount: 0,
      missingColumnCount: 0,
      missingReferencedTableCount: 0,
      missingReferencedColumnCount: 1,
      issues: [{
        constraintId: `${PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATION_INDEX_TABLE_ID}.foreign_key.relationId`,
        tableId: PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATION_INDEX_TABLE_ID,
        issueType: "missing_referenced_column",
        referencedTableId: PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS_TABLE_ID,
        referencedColumnId: "missingId"
      }]
    });
  });
});
