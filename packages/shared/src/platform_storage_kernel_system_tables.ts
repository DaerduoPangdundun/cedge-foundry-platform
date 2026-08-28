import type {
  PlatformStorageKernelCapability,
  PlatformStorageKernel,
  PlatformStorageKernelMember,
  PlatformStorageKernelProvider,
  PlatformStorageKernelProviderPrimitiveRelation,
  PlatformStorageKernelProviderPrimitiveRelationIntegrity
} from "./platform_storage_kernel_core.js";
import {
  PLATFORM_STORAGE_KERNEL_CONTRACT,
  PLATFORM_STORAGE_KERNEL_MEMBERS
} from "./platform_storage_kernel_core.js";
import type { PlatformKernelCatalogCoverageStatus } from "./platform_kernel_catalog.js";
import {
  PLATFORM_STORAGE_KERNEL_PRIMITIVE_PROJECTION_INTEGRITY_INDEX_TABLE_ID,
  PLATFORM_STORAGE_KERNEL_PRIMITIVE_PROJECTION_INTEGRITY_TABLE_ID,
  PLATFORM_STORAGE_KERNEL_PRIMITIVE_PROJECTION_RECORD_INDEX_TABLE_ID,
  PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATION_INDEX_TABLE_ID,
  PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATION_INTEGRITY_TABLE_ID,
  PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS_TABLE_ID
} from "./platform_storage_kernel_catalog_contract.js";
import type {
  PlatformStorageKernelPrimitiveProjectionAudit,
  PlatformStorageKernelPrimitiveProjectionIssue,
  PlatformStorageKernelPrimitiveProjectionRecord
} from "./platform_storage_kernel_projection.js";

export type PlatformStorageKernelSystemTableId =
  | typeof PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS_TABLE_ID
  | typeof PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATION_INDEX_TABLE_ID
  | typeof PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATION_INTEGRITY_TABLE_ID
  | typeof PLATFORM_STORAGE_KERNEL_PRIMITIVE_PROJECTION_INTEGRITY_TABLE_ID
  | typeof PLATFORM_STORAGE_KERNEL_PRIMITIVE_PROJECTION_INTEGRITY_INDEX_TABLE_ID
  | typeof PLATFORM_STORAGE_KERNEL_PRIMITIVE_PROJECTION_RECORD_INDEX_TABLE_ID;
export type PlatformStorageKernelSystemTableSource =
  | "provider_primitive_relations"
  | "provider_primitive_relation_index"
  | "provider_primitive_relation_integrity"
  | "primitive_projection_integrity"
  | "primitive_projection_integrity_index"
  | "primitive_projection_record_index";
export type PlatformStorageKernelSystemTableColumnType = "string" | "enum";

export interface PlatformStorageKernelCatalogRelationIntegrity {
  status: PlatformStorageKernelProviderPrimitiveRelationIntegrity["status"];
  relationRowCount: number;
  relationIndexCount: number;
  relationIssueCount: number;
  duplicateIdCount: number;
  idMismatchCount: number;
  missingIndexedIdCount: number;
  orphanReferenceCount: number;
}

export interface PlatformStorageKernelSystemTableColumn {
  id: string;
  type: PlatformStorageKernelSystemTableColumnType;
  required: boolean;
  allowedValues?: string[];
}

export interface PlatformStorageKernelSystemTable {
  id: PlatformStorageKernelSystemTableId;
  kind: "platform_storage_kernel_system_table";
  source: PlatformStorageKernelSystemTableSource;
  primaryKey: "id" | "relationId" | "issueId" | "recordId";
  columnCount: number;
  columns: PlatformStorageKernelSystemTableColumn[];
  rowCount: number;
  status: PlatformKernelCatalogCoverageStatus;
}

export type PlatformStorageKernelProviderPrimitiveRelationIntegrityIssueType =
  | "duplicate_id"
  | "id_mismatch"
  | "missing_indexed_id"
  | "orphan_reference";

export type PlatformStorageKernelProviderPrimitiveRelationIntegrityReferenceType =
  | "member"
  | "provider"
  | "primitive";

export type PlatformStorageKernelProviderPrimitiveRelationRow =
  PlatformStorageKernelProviderPrimitiveRelation & {
    tableId: typeof PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS_TABLE_ID;
  };

export type PlatformStorageKernelProviderPrimitiveRelationIndexRow = Omit<
  PlatformStorageKernelProviderPrimitiveRelationRow,
  "id" | "tableId"
> & {
  tableId: typeof PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATION_INDEX_TABLE_ID;
  relationId: PlatformStorageKernelProviderPrimitiveRelation["id"];
};

export interface PlatformStorageKernelProviderPrimitiveRelationIntegrityRow {
  tableId: typeof PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATION_INTEGRITY_TABLE_ID;
  issueId: string;
  issueType: PlatformStorageKernelProviderPrimitiveRelationIntegrityIssueType;
  relationId?: string;
  referenceType?: PlatformStorageKernelProviderPrimitiveRelationIntegrityReferenceType;
  reference?: string;
}

export type PlatformStorageKernelPrimitiveProjectionIntegrityRow =
  PlatformStorageKernelPrimitiveProjectionIssue;

export type PlatformStorageKernelPrimitiveProjectionRecordIndexRow =
  PlatformStorageKernelPrimitiveProjectionRecord & {
    primitive: PlatformStorageKernelCapability;
  };

export type PlatformStorageKernelSystemTableRecord =
  | PlatformStorageKernelProviderPrimitiveRelationRow
  | PlatformStorageKernelProviderPrimitiveRelationIndexRow
  | PlatformStorageKernelProviderPrimitiveRelationIntegrityRow
  | PlatformStorageKernelPrimitiveProjectionIntegrityRow
  | PlatformStorageKernelPrimitiveProjectionRecordIndexRow;

export type PlatformStorageKernelSystemTableRecordMap = Partial<Record<
  PlatformStorageKernelSystemTableId,
  PlatformStorageKernelSystemTableRecord[]
>>;

export function platformStorageKernelCatalogRelationIntegrity(
  kernel: PlatformStorageKernel
): PlatformStorageKernelCatalogRelationIntegrity {
  const integrity = kernel.providerPrimitiveRelationIntegrity;
  const orphanReferenceCount = integrity.orphanMembers.length + integrity.orphanProviders.length + integrity.orphanPrimitives.length;
  const relationIssueCount = integrity.duplicateIds.length + integrity.idMismatches.length +
    integrity.missingIndexedIds.length + orphanReferenceCount;
  return {
    status: integrity.status,
    relationRowCount: kernel.providerPrimitiveRelations.length,
    relationIndexCount: Object.keys(kernel.providerPrimitiveRelationIndex).length,
    relationIssueCount,
    duplicateIdCount: integrity.duplicateIds.length,
    idMismatchCount: integrity.idMismatches.length,
    missingIndexedIdCount: integrity.missingIndexedIds.length,
    orphanReferenceCount
  };
}

export function platformStorageKernelSystemTables(
  kernel: PlatformStorageKernel,
  relationIntegrity: PlatformStorageKernelCatalogRelationIntegrity,
  projectionIntegrity: PlatformStorageKernelPrimitiveProjectionAudit
): PlatformStorageKernelSystemTable[] {
  const relationStatus = relationIntegrity.status === "ready" ? "ready" : "partial";
  const relationColumns = platformStorageKernelRelationColumns();
  const integrityIssueColumns = platformStorageKernelIntegrityIssueColumns();
  const projectionIssueColumns = platformStorageKernelProjectionIssueColumns();
  const projectionRecordIndexColumns = platformStorageKernelProjectionRecordIndexColumns();
  return [{
    id: PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS_TABLE_ID,
    kind: "platform_storage_kernel_system_table",
    source: "provider_primitive_relations",
    primaryKey: "id",
    columnCount: relationColumns.length,
    columns: relationColumns,
    rowCount: kernel.providerPrimitiveRelations.length,
    status: relationStatus
  }, {
    id: PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATION_INDEX_TABLE_ID,
    kind: "platform_storage_kernel_system_table",
    source: "provider_primitive_relation_index",
    primaryKey: "relationId",
    columnCount: relationColumns.length,
    columns: relationColumns.map((column) =>
      column.id === "id" ? { ...column, id: "relationId" } : column
    ),
    rowCount: Object.keys(kernel.providerPrimitiveRelationIndex).length,
    status: relationStatus
  }, {
    id: PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATION_INTEGRITY_TABLE_ID,
    kind: "platform_storage_kernel_system_table",
    source: "provider_primitive_relation_integrity",
    primaryKey: "issueId",
    columnCount: integrityIssueColumns.length,
    columns: integrityIssueColumns,
    rowCount: relationIntegrity.relationIssueCount,
    status: relationStatus
  }, {
    id: PLATFORM_STORAGE_KERNEL_PRIMITIVE_PROJECTION_INTEGRITY_TABLE_ID,
    kind: "platform_storage_kernel_system_table",
    source: "primitive_projection_integrity",
    primaryKey: "issueId",
    columnCount: projectionIssueColumns.length,
    columns: projectionIssueColumns,
    rowCount: projectionIntegrity.issueCount,
    status: projectionIntegrity.status
  }, {
    id: PLATFORM_STORAGE_KERNEL_PRIMITIVE_PROJECTION_INTEGRITY_INDEX_TABLE_ID,
    kind: "platform_storage_kernel_system_table",
    source: "primitive_projection_integrity_index",
    primaryKey: "issueId",
    columnCount: projectionIssueColumns.length,
    columns: projectionIssueColumns,
    rowCount: projectionIntegrity.issueIndexCount,
    status: projectionIntegrity.status
  }, {
    id: PLATFORM_STORAGE_KERNEL_PRIMITIVE_PROJECTION_RECORD_INDEX_TABLE_ID,
    kind: "platform_storage_kernel_system_table",
    source: "primitive_projection_record_index",
    primaryKey: "recordId",
    columnCount: projectionRecordIndexColumns.length,
    columns: projectionRecordIndexColumns,
    rowCount: projectionIntegrity.recordIndexCount,
    status: projectionIntegrity.status
  }];
}

export function platformStorageKernelSystemTableRecords(
  kernel: PlatformStorageKernel,
  projectionIntegrity: PlatformStorageKernelPrimitiveProjectionAudit
): PlatformStorageKernelSystemTableRecordMap {
  const relationRows: PlatformStorageKernelProviderPrimitiveRelationRow[] = kernel.providerPrimitiveRelations.map((relation) => ({
    tableId: PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS_TABLE_ID,
    ...relation
  }));
  const relationIndexRows: PlatformStorageKernelProviderPrimitiveRelationIndexRow[] =
    Object.values(kernel.providerPrimitiveRelationIndex).map((relation) => ({
      tableId: PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATION_INDEX_TABLE_ID,
      relationId: relation.id,
      member: relation.member,
      provider: relation.provider,
      primitive: relation.primitive
    }));
  const integrityRows = platformStorageKernelProviderPrimitiveRelationIntegrityRows(
    kernel.providerPrimitiveRelationIntegrity
  );
  return {
    [PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS_TABLE_ID]: relationRows,
    [PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATION_INDEX_TABLE_ID]: relationIndexRows,
    [PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATION_INTEGRITY_TABLE_ID]: integrityRows,
    [PLATFORM_STORAGE_KERNEL_PRIMITIVE_PROJECTION_INTEGRITY_TABLE_ID]: [...projectionIntegrity.issues],
    [PLATFORM_STORAGE_KERNEL_PRIMITIVE_PROJECTION_INTEGRITY_INDEX_TABLE_ID]: Object.values(projectionIntegrity.issueIndex),
    [PLATFORM_STORAGE_KERNEL_PRIMITIVE_PROJECTION_RECORD_INDEX_TABLE_ID]:
      platformStorageKernelPrimitiveProjectionRecordIndexRows(projectionIntegrity)
  };
}

function platformStorageKernelPrimitiveProjectionRecordIndexRows(
  projectionIntegrity: PlatformStorageKernelPrimitiveProjectionAudit
): PlatformStorageKernelPrimitiveProjectionRecordIndexRow[] {
  return projectionIntegrity.tables.flatMap((table) =>
    Object.values(table.recordIndex).map((record) => ({
      primitive: table.primitive,
      ...record
    }))
  );
}

function platformStorageKernelProviderPrimitiveRelationIntegrityRows(
  integrity: PlatformStorageKernelProviderPrimitiveRelationIntegrity
): PlatformStorageKernelProviderPrimitiveRelationIntegrityRow[] {
  return [
    ...integrity.duplicateIds.map((relationId) =>
      platformStorageKernelProviderPrimitiveRelationIntegrityRelationRow("duplicate_id", relationId)
    ),
    ...integrity.idMismatches.map((relationId) =>
      platformStorageKernelProviderPrimitiveRelationIntegrityRelationRow("id_mismatch", relationId)
    ),
    ...integrity.missingIndexedIds.map((relationId) =>
      platformStorageKernelProviderPrimitiveRelationIntegrityRelationRow("missing_indexed_id", relationId)
    ),
    ...integrity.orphanMembers.map((member) =>
      platformStorageKernelProviderPrimitiveRelationIntegrityReferenceRow("member", member)
    ),
    ...integrity.orphanProviders.map((provider) =>
      platformStorageKernelProviderPrimitiveRelationIntegrityReferenceRow("provider", provider)
    ),
    ...integrity.orphanPrimitives.map((primitive) =>
      platformStorageKernelProviderPrimitiveRelationIntegrityReferenceRow("primitive", primitive)
    )
  ];
}

function platformStorageKernelProviderPrimitiveRelationIntegrityRelationRow(
  issueType: Exclude<PlatformStorageKernelProviderPrimitiveRelationIntegrityIssueType, "orphan_reference">,
  relationId: string
): PlatformStorageKernelProviderPrimitiveRelationIntegrityRow {
  return {
    tableId: PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATION_INTEGRITY_TABLE_ID,
    issueId: `${issueType}:${relationId}`,
    issueType,
    relationId
  };
}

function platformStorageKernelProviderPrimitiveRelationIntegrityReferenceRow(
  referenceType: PlatformStorageKernelProviderPrimitiveRelationIntegrityReferenceType,
  reference: PlatformStorageKernelMember | PlatformStorageKernelProvider | PlatformStorageKernelCapability
): PlatformStorageKernelProviderPrimitiveRelationIntegrityRow {
  return {
    tableId: PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATION_INTEGRITY_TABLE_ID,
    issueId: `orphan_reference:${referenceType}:${reference}`,
    issueType: "orphan_reference",
    referenceType,
    reference
  };
}

function platformStorageKernelRelationColumns(): PlatformStorageKernelSystemTableColumn[] {
  return [{
    id: "id",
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
  }, {
    id: "primitive",
    type: "enum",
    required: true,
    allowedValues: [...PLATFORM_STORAGE_KERNEL_CONTRACT.owns]
  }];
}

function platformStorageKernelIntegrityIssueColumns(): PlatformStorageKernelSystemTableColumn[] {
  return [{
    id: "issueId",
    type: "string",
    required: true
  }, {
    id: "issueType",
    type: "enum",
    required: true,
    allowedValues: [
      "duplicate_id",
      "id_mismatch",
      "missing_indexed_id",
      "orphan_reference"
    ]
  }, {
    id: "relationId",
    type: "string",
    required: false
  }, {
    id: "referenceType",
    type: "enum",
    required: false,
    allowedValues: ["member", "provider", "primitive"]
  }, {
    id: "reference",
    type: "string",
    required: false
  }];
}

function platformStorageKernelProjectionIssueColumns(): PlatformStorageKernelSystemTableColumn[] {
  return [{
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
  }];
}

function platformStorageKernelProjectionRecordIndexColumns(): PlatformStorageKernelSystemTableColumn[] {
  return [{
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
  }];
}
