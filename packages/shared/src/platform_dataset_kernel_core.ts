import type { PlatformMirrorKernelGovernanceSnapshot } from "./platform_mirror_kernel_core.js";
import { platformDatasetKernelFixedValueDigest } from "./platform_dataset_kernel_fixed_digest.js";
import type {
  PlatformKernelCatalogCapabilitySummary,
  PlatformKernelCatalogCoverage
} from "./platform_kernel_catalog.js";

export type PlatformDatasetKernelGovernedActiveViewReadStatus =
  | "ready"
  | "projection_blocked"
  | "missing_active_view"
  | "active_view_identity_mismatch"
  | "missing_dataset_transaction"
  | "dataset_transaction_identity_mismatch"
  | "dataset_transaction_not_committed"
  | "dataset_transaction_temporal_mismatch"
  | "missing_projection_ledger"
  | "projection_ledger_mismatch"
  | "missing_schema_governance"
  | "schema_governance_identity_mismatch"
  | "missing_lineage_contract"
  | "lineage_contract_identity_mismatch"
  | "missing_row_events"
  | "row_event_count_mismatch"
  | "row_event_identity_mismatch"
  | "row_event_source_mismatch"
  | "row_event_payload_mismatch"
  | "row_event_operation_mismatch"
  | "row_event_schema_governance_mismatch"
  | "row_event_content_digest_mismatch"
  | "row_event_key_mismatch"
  | "row_event_temporal_mismatch"
  | "row_event_relation_mismatch"
  | "active_view_commit_mismatch"
  | "active_view_content_digest_mismatch"
  | "schema_digest_mismatch"
  | "schema_version_mismatch"
  | "schema_fingerprint_mismatch"
  | "schema_review_state_mismatch"
  | "schema_change_status_mismatch"
  | "schema_evidence_mismatch"
  | "active_view_row_count_mismatch"
  | "lineage_contract_mismatch";

export const PLATFORM_DATASET_KERNEL_VERSION = "2026-06-22";
export const PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_ID_PREFIX = "platform_storage_kernel.primitive";

export const PLATFORM_DATASET_KERNEL_PROVIDERS = [
  "project_resource_files",
  "data_connection_mirror",
  "data_connection_writeback",
  "object_index",
  "global_search",
  "ontology_projection",
  "marketplace_installation",
  "action_write_proposal",
  "asset_graph",
  "workflow_lineage",
  "code_repository",
  "logic_run_history",
  "agent_run_history"
] as const;

export type PlatformDatasetKernelProvider = typeof PLATFORM_DATASET_KERNEL_PROVIDERS[number];

export type PlatformDatasetKernelTransactionOperation =
  | "snapshot"
  | "append"
  | "update"
  | "delete"
  | "compact";

export type PlatformDatasetKernelTransactionStatus = "open" | "committed" | "aborted";

export type PlatformDatasetKernelRowOperation = "upsert" | "delete";

export type PlatformDatasetKernelContractPrimitive =
  | "dataset_transaction"
  | "row_event"
  | "active_view"
  | "schema_governance"
  | "lineage_contract";

export type PlatformDatasetKernelPrimitiveTableId =
  `${typeof PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_ID_PREFIX}.${PlatformDatasetKernelContractPrimitive}`;

export type PlatformDatasetKernelPrimitiveTableIdIndex = Record<
  PlatformDatasetKernelContractPrimitive,
  PlatformDatasetKernelPrimitiveTableId
>;

export const PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS: PlatformDatasetKernelPrimitiveTableIdIndex = {
  dataset_transaction: "platform_storage_kernel.primitive.dataset_transaction",
  row_event: "platform_storage_kernel.primitive.row_event",
  active_view: "platform_storage_kernel.primitive.active_view",
  schema_governance: "platform_storage_kernel.primitive.schema_governance",
  lineage_contract: "platform_storage_kernel.primitive.lineage_contract"
};

export type PlatformDatasetKernelProviderCapability =
  | PlatformDatasetKernelContractPrimitive
  | "read_model"
  | "mirror_governance";

export interface PlatformDatasetKernelDatasetRef {
  datasetId: string;
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
  objectTypeId?: string;
}

export interface PlatformDatasetKernelSourceRef {
  provider: PlatformDatasetKernelProvider;
  sourceId: string;
  sourceInstanceId?: string;
  sourceSystem?: string;
  mirrorId?: string;
  runId?: string;
}

export interface PlatformDatasetKernelHistoricalWriteContract {
  provider: PlatformDatasetKernelProvider;
  dataset: PlatformDatasetKernelDatasetRef;
  sourceSystem: string;
  persistence: {
    area: string;
    transactionStream: string;
    committedEventType: string;
  };
  diagnostics: {
    lineageEvidence: string;
    rowEvent: string;
    activeViewUnchanged: string;
  };
}

export interface PlatformDatasetKernelSchemaGovernance {
  tableId?: PlatformDatasetKernelPrimitiveTableId;
  recordId?: string;
  schemaDigest?: string;
  schemaVersion?: string;
  fieldFingerprint?: string;
  reviewState?: string;
  changeStatus?: "first_seen" | "unchanged" | "changed";
  evidence: string[];
}

/** Normalized reference to the projection's canonical schema primitive. */
export interface PlatformDatasetKernelSchemaGovernanceReference {
  kind: "platform_dataset_kernel_schema_governance_reference";
  tableId: PlatformDatasetKernelPrimitiveTableId;
  recordId: string;
  schemaDigest: string;
}

export interface PlatformDatasetKernelLineageContract {
  tableId?: PlatformDatasetKernelPrimitiveTableId;
  recordId?: string;
  upstream: PlatformDatasetKernelSourceRef[];
  downstream: PlatformDatasetKernelDatasetRef[];
  evidence: string[];
}

export interface PlatformDatasetKernelTransaction {
  kernelVersion: typeof PLATFORM_DATASET_KERNEL_VERSION;
  tableId?: PlatformDatasetKernelPrimitiveTableId;
  recordId?: string;
  transactionId: string;
  dataset: PlatformDatasetKernelDatasetRef;
  operation: PlatformDatasetKernelTransactionOperation;
  status: PlatformDatasetKernelTransactionStatus;
  committedAt: string;
  createdAt?: string;
  actor?: string;
  source: PlatformDatasetKernelSourceRef;
  metrics?: {
    rowCount?: number;
    fileCount?: number;
    byteCount?: number;
  };
  schemaGovernance?: PlatformDatasetKernelSchemaGovernance;
  lineage?: PlatformDatasetKernelLineageContract;
}

export interface PlatformDatasetKernelRowEvent {
  kernelVersion: typeof PLATFORM_DATASET_KERNEL_VERSION;
  tableId?: PlatformDatasetKernelPrimitiveTableId;
  recordId?: string;
  eventId: string;
  rowId: string;
  dataset: PlatformDatasetKernelDatasetRef;
  operation: PlatformDatasetKernelRowOperation;
  transactionId?: string;
  sourcePrimaryKey?: string;
  contentDigest?: string;
  payload: Record<string, unknown>;
  searchText?: string;
  committedAt: string;
  ingestedAt?: string;
  deletedAt?: string;
  diagnostics: string[];
  source: PlatformDatasetKernelSourceRef;
  schemaGovernance?: PlatformDatasetKernelSchemaGovernance;
  schemaGovernanceReference?: PlatformDatasetKernelSchemaGovernanceReference;
  lineage?: PlatformDatasetKernelLineageContract;
}

export interface PlatformDatasetKernelActiveView {
  tableId?: PlatformDatasetKernelPrimitiveTableId;
  recordId?: string;
  dataset: PlatformDatasetKernelDatasetRef;
  viewId: string;
  transactionId?: string;
  transactionCommittedAt?: string;
  branchName?: string;
  /** Scope of the row count and content digest. Older views can omit this field. */
  coverage?: "full_snapshot" | "change_batch";
  rowCount?: number;
  fileCount?: number;
  contentDigest?: string;
  schemaDigest?: string;
  generatedAt: string;
}

export interface PlatformDatasetKernelGovernedDatasetView {
  kernelVersion: typeof PLATFORM_DATASET_KERNEL_VERSION;
  activeView: PlatformDatasetKernelActiveView;
  mirror: PlatformMirrorKernelGovernanceSnapshot;
  lineage: PlatformDatasetKernelLineageContract;
}

export interface PlatformDatasetKernelMetadata {
  contractVersion: typeof PLATFORM_DATASET_KERNEL_VERSION;
  primitiveTableIds?: PlatformDatasetKernelPrimitiveTableId[];
  adapters?: PlatformDatasetKernelProviderAdapterManifest[];
  activeView?: PlatformDatasetKernelActiveView;
  schemaGovernance?: PlatformDatasetKernelSchemaGovernance;
  lineage?: PlatformDatasetKernelLineageContract;
  mirror?: PlatformMirrorKernelGovernanceSnapshot;
}

export interface PlatformDatasetKernelReadModel extends PlatformDatasetKernelMetadata {
  generatedAt: string;
  dataset?: PlatformDatasetKernelDatasetRef;
  transactions?: PlatformDatasetKernelTransaction[];
  rowEvents?: PlatformDatasetKernelRowEvent[];
}

export type PlatformDatasetKernelLineageMetadata = PlatformDatasetKernelMetadata & {
  lineage: PlatformDatasetKernelLineageContract;
};

export type PlatformDatasetKernelActiveViewMetadata = PlatformDatasetKernelLineageMetadata & {
  activeView: PlatformDatasetKernelActiveView;
};

export type PlatformDatasetKernelLineageReadModel = PlatformDatasetKernelReadModel & {
  lineage: PlatformDatasetKernelLineageContract;
};

export type PlatformDatasetKernelActiveViewReadModel = PlatformDatasetKernelLineageReadModel & {
  activeView: PlatformDatasetKernelActiveView;
};

export type PlatformDatasetKernelTransactionReadModel = PlatformDatasetKernelReadModel & {
  transactions: PlatformDatasetKernelTransaction[];
};

export interface PlatformDatasetKernelProjectionPublishReceipt {
  kind: "platform_dataset_kernel_projection_publish_receipt";
  status: "published" | "already_published";
  provider: PlatformDatasetKernelProvider;
  dataset: PlatformDatasetKernelDatasetRef;
  transactionId: string;
  ledgerTransactionId: string;
  rowEventCount: number;
  activeView?: {
    recordId?: string;
    viewId: string;
    transactionId?: string;
    generatedAt: string;
  };
}

export type PlatformDatasetKernelRowEventReadModel = PlatformDatasetKernelLineageReadModel & {
  rowEvents: PlatformDatasetKernelRowEvent[];
};

export type PlatformDatasetKernelMirrorReadModel = PlatformDatasetKernelReadModel & {
  mirror: PlatformMirrorKernelGovernanceSnapshot;
};

export type PlatformDatasetKernelGovernedReadModel = PlatformDatasetKernelActiveViewReadModel
  & PlatformDatasetKernelMirrorReadModel;

export function platformDatasetKernelMetadata<T extends Omit<PlatformDatasetKernelMetadata, "contractVersion">>(
  metadata: T
): PlatformDatasetKernelMetadata & T {
  const envelope = platformDatasetKernelPrimitiveEnvelope(metadata);
  return {
    contractVersion: PLATFORM_DATASET_KERNEL_VERSION,
    ...metadata,
    ...envelope
  };
}

export function platformDatasetKernelReadModel<T extends Omit<PlatformDatasetKernelReadModel, "contractVersion">>(
  readModel: T
): PlatformDatasetKernelReadModel & T {
  const envelope = platformDatasetKernelPrimitiveEnvelope(readModel);
  return {
    contractVersion: PLATFORM_DATASET_KERNEL_VERSION,
    ...readModel,
    ...envelope
  };
}

export function platformDatasetKernelPrimitiveTableId(
  primitive: PlatformDatasetKernelContractPrimitive
): PlatformDatasetKernelPrimitiveTableId {
  return PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS[primitive];
}

export function platformDatasetKernelPrimitiveRecordId(
  primitive: PlatformDatasetKernelContractPrimitive,
  value: object
): string {
  const tableId = platformDatasetKernelPrimitiveTableId(primitive);
  const record = value as Record<string, unknown>;
  const key = platformDatasetKernelPrimitiveRecordKey(primitive, record);
  return `${tableId}:${key}`;
}

function platformDatasetKernelPrimitiveEnvelope(
  value: Partial<PlatformDatasetKernelReadModel>
): Partial<PlatformDatasetKernelReadModel> {
  const primitiveTableIds = platformDatasetKernelPrimitiveTableIds(value);
  return {
    ...(primitiveTableIds.length ? { primitiveTableIds } : {}),
    ...(value.activeView ? {
      activeView: platformDatasetKernelPrimitiveRecord(value.activeView, "active_view")
    } : {}),
    ...(value.schemaGovernance ? {
      schemaGovernance: platformDatasetKernelPrimitiveRecord(value.schemaGovernance, "schema_governance")
    } : {}),
    ...(value.lineage ? {
      lineage: platformDatasetKernelPrimitiveRecord(value.lineage, "lineage_contract")
    } : {}),
    ...(value.transactions ? {
      transactions: platformDatasetKernelPrimitiveRecords(value.transactions, "dataset_transaction")
    } : {}),
    ...(value.rowEvents ? {
      rowEvents: platformDatasetKernelPrimitiveRecords(value.rowEvents, "row_event")
    } : {})
  };
}

function platformDatasetKernelPrimitiveTableIds(
  value: Partial<PlatformDatasetKernelReadModel>
): PlatformDatasetKernelPrimitiveTableId[] {
  const primitiveIds: PlatformDatasetKernelPrimitiveTableId[] = [];
  if (value.transactions?.length) {
    primitiveIds.push(PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction);
  }
  if (value.rowEvents?.length) {
    primitiveIds.push(PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.row_event);
  }
  if (value.activeView) {
    primitiveIds.push(PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.active_view);
  }
  if (value.schemaGovernance) {
    primitiveIds.push(PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.schema_governance);
  }
  if (value.lineage) {
    primitiveIds.push(PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.lineage_contract);
  }
  return [...new Set(primitiveIds)];
}

function platformDatasetKernelPrimitiveRecord<T extends object>(
  value: T,
  primitive: PlatformDatasetKernelContractPrimitive
): T & { recordId: string; tableId: PlatformDatasetKernelPrimitiveTableId } {
  if (platformDatasetKernelPrimitiveRecordReady(value, primitive)) {
    return value as T & { recordId: string; tableId: PlatformDatasetKernelPrimitiveTableId };
  }
  return {
    ...value,
    tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS[primitive],
    recordId: platformDatasetKernelPrimitiveRecordId(primitive, value)
  };
}

function platformDatasetKernelPrimitiveRecords<T extends object>(
  values: T[],
  primitive: PlatformDatasetKernelContractPrimitive
): Array<T & { recordId: string; tableId: PlatformDatasetKernelPrimitiveTableId }> {
  if (values.every((value) => platformDatasetKernelPrimitiveRecordReady(value, primitive))) {
    return values as Array<T & { recordId: string; tableId: PlatformDatasetKernelPrimitiveTableId }>;
  }
  return values.map((value) => platformDatasetKernelPrimitiveRecord(value, primitive));
}

function platformDatasetKernelPrimitiveRecordReady(
  value: object,
  primitive: PlatformDatasetKernelContractPrimitive
): boolean {
  const record = value as Record<string, unknown>;
  return record.tableId === PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS[primitive]
    && record.recordId === platformDatasetKernelPrimitiveRecordId(primitive, value);
}

function platformDatasetKernelPrimitiveRecordKey(
  primitive: PlatformDatasetKernelContractPrimitive,
  record: Record<string, unknown>
): string {
  if (primitive === "dataset_transaction") return stringRecordKey(record.transactionId);
  if (primitive === "row_event") return stringRecordKey(record.eventId);
  if (primitive === "active_view") {
    const scope = datasetScopeRecordKey(record.dataset);
    return stringRecordKey(scope.length ? [record.viewId, ...scope] : record.viewId);
  }
  if (primitive === "schema_governance") {
    // A schema digest describes a shape. Distinct publications of the same
    // shape can have different approvals and evidence. Keep both records so
    // one scope cannot replace another scope's proof in the primitive store.
    return platformDatasetKernelFixedValueDigest("schema-v2", [
      record.schemaDigest ?? null,
      record.schemaVersion ?? null,
      record.fieldFingerprint ?? null,
      record.reviewState ?? null,
      record.changeStatus ?? null,
      record.evidence ?? null
    ]);
  }
  return platformDatasetKernelFixedValueDigest(
    "lineage",
    record.evidence ?? record.downstream ?? record.upstream
  );
}

function datasetScopeRecordKey(dataset: unknown): string[] {
  if (!dataset || typeof dataset !== "object") return [];
  const record = dataset as Record<string, unknown>;
  return [
    ["project", record.projectId],
    ["resource", record.resourceId],
    ["resourceType", record.resourceType],
    ["objectType", record.objectTypeId]
  ].flatMap(([label, value]) =>
    typeof value === "string" && value.length ? [`${label}:${value}`] : []
  );
}

function stringRecordKey(value: unknown): string {
  if (typeof value === "string" && value.length) return value;
  if (Array.isArray(value) && value.length && value.length <= 16 && value.every((item) => typeof item === "string")) {
    return value.join("|");
  }
  if (value && typeof value === "object") return platformDatasetKernelFixedValueDigest("identity", value);
  return "unknown";
}

export interface PlatformDatasetKernelContract {
  kind: "platform_dataset_kernel_contract";
  version: typeof PLATFORM_DATASET_KERNEL_VERSION;
  owns: PlatformDatasetKernelContractPrimitive[];
  providers: PlatformDatasetKernelProvider[];
}

export interface PlatformDatasetKernelProviderAdapterManifest {
  provider: PlatformDatasetKernelProvider;
  module: string;
  label: string;
  capabilities: PlatformDatasetKernelProviderCapability[];
  historicalWrite?: {
    datasetId: string;
    resourceType: string;
    sourceSystem: string;
    persistence: PlatformDatasetKernelHistoricalWriteContract["persistence"];
    diagnostics: PlatformDatasetKernelHistoricalWriteContract["diagnostics"];
  };
}

export interface PlatformDatasetKernelProviderRegistry {
  kind: "platform_dataset_kernel_provider_registry";
  version: typeof PLATFORM_DATASET_KERNEL_VERSION;
  adapters: PlatformDatasetKernelProviderAdapterManifest[];
}

export type PlatformDatasetKernelCapabilityIndex = Record<
  PlatformDatasetKernelProviderCapability,
  PlatformDatasetKernelProvider[]
>;

export interface PlatformDatasetKernel {
  kind: "platform_dataset_kernel";
  version: typeof PLATFORM_DATASET_KERNEL_VERSION;
  contract: PlatformDatasetKernelContract;
  providerRegistry: PlatformDatasetKernelProviderRegistry;
  capabilityIndex: PlatformDatasetKernelCapabilityIndex;
}

export type PlatformDatasetKernelCapabilitySummary = PlatformKernelCatalogCapabilitySummary<
  PlatformDatasetKernelProviderCapability,
  PlatformDatasetKernelProvider
>;

export type PlatformDatasetKernelCatalogCoverage = PlatformKernelCatalogCoverage<
  PlatformDatasetKernelProvider,
  PlatformDatasetKernelContractPrimitive
>;

export interface PlatformDatasetKernelCatalog {
  kind: "platform_dataset_kernel_catalog";
  version: typeof PLATFORM_DATASET_KERNEL_VERSION;
  kernel: PlatformDatasetKernel;
  providerCount: number;
  capabilityCount: number;
  coverage: PlatformDatasetKernelCatalogCoverage;
  capabilities: PlatformDatasetKernelCapabilitySummary[];
}

export const PLATFORM_DATASET_KERNEL_CONTRACT: PlatformDatasetKernelContract = {
  kind: "platform_dataset_kernel_contract",
  version: PLATFORM_DATASET_KERNEL_VERSION,
  owns: ["dataset_transaction", "row_event", "active_view", "schema_governance", "lineage_contract"],
  providers: [...PLATFORM_DATASET_KERNEL_PROVIDERS]
};
