import type {
  PlatformDatasetKernelActiveView,
  PlatformDatasetKernelContractPrimitive,
  PlatformDatasetKernelLineageContract,
  PlatformDatasetKernelProjectionPublishReceipt,
  PlatformDatasetKernelRowEvent,
  PlatformDatasetKernelSchemaGovernance,
  PlatformDatasetKernelTransaction,
  PlatformDatasetKernelTransactionCommitContract,
  PlatformDatasetKernelTransactionProjectionReadModel
} from "#shared/platform-dataset-kernel";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import type {
  PlatformDatasetKernelGovernedActiveViewReadStatus
} from "./platform_dataset_kernel_governed_read_status.js";
import type {
  PlatformPersistenceRecord,
  PlatformPersistenceTransaction
} from "./platform_persistence_primitives.js";
import type { CompactProjectFileRowEvent } from "./platform_dataset_kernel_project_file_row_event_storage.js";

export const PLATFORM_DATASET_KERNEL_PROJECTION_AREA = "dataset-kernel";
export const PLATFORM_DATASET_KERNEL_PROJECTION_STREAM = "write-projections";

export const PLATFORM_DATASET_KERNEL_RUNTIME_PRIMITIVES: PlatformDatasetKernelContractPrimitive[] = [
  "dataset_transaction",
  "row_event",
  "active_view",
  "schema_governance",
  "lineage_contract"
];

export interface PlatformDatasetKernelProjectionLedgerOptions extends PlatformTenantScope {
  namespace?: string;
  actor?: string;
  createdAt?: string;
  /**
   * Data Connection keeps the authoritative row payload in its dedicated
   * mirror event journal.  New Dataset Kernel row-event primitives may store
   * a tenant-scoped reference instead of copying that payload a second time.
   * All other providers remain inline by default.
   */
  dataConnectionRowEventStorage?: "inline" | "mirror_event_reference";
}

export interface PlatformDatasetKernelDataConnectionRowEventReference {
  kind: "platform_dataset_kernel_data_connection_row_event_reference";
  namespace: string;
  eventId: string;
}

export type PlatformDatasetKernelStoredRowEvent = PlatformDatasetKernelRowEvent & {
  dataConnectionRowEventReference?: PlatformDatasetKernelDataConnectionRowEventReference;
};

export interface PlatformDatasetKernelProjectionLedgerQuery extends PlatformTenantScope {
  namespace?: string;
  transactionId?: string;
  afterSeq?: number;
  limit?: number;
}

export interface PlatformDatasetKernelPrimitiveRuntimeInventoryQuery extends PlatformTenantScope {
  namespace?: string;
  primitiveLimit?: number;
  activeViewLimit?: number;
  publishLimit?: number;
  publishProofMode?: "governed-active-view" | "projection-head";
  publishScanLimit?: number;
}

export interface PlatformDatasetKernelPrimitiveRecordQuery extends PlatformTenantScope {
  namespace?: string;
  cursor?: string;
  datasetId?: string;
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
  objectTypeId?: string;
  recordId?: string;
  provider?: PlatformDatasetKernelProjectionLedgerPayload["provider"];
  transactionId?: string;
  limit?: number;
}

export type PlatformDatasetKernelPrimitivePayload =
  | PlatformDatasetKernelTransaction
  | PlatformDatasetKernelRowEvent
  | CompactProjectFileRowEvent
  | PlatformDatasetKernelActiveView
  | PlatformDatasetKernelSchemaGovernance
  | PlatformDatasetKernelLineageContract;

export type PlatformDatasetKernelPrimitiveRecord =
  PlatformPersistenceRecord<PlatformDatasetKernelPrimitivePayload>;

export interface PlatformDatasetKernelActiveViewInventoryItem {
  recordId: string;
  datasetId: string;
  viewId: string;
  transactionId?: string;
  coverage?: PlatformDatasetKernelActiveView["coverage"];
  rowCount?: number;
  updatedAt: string;
}

export type PlatformDatasetKernelLedgerTransactionProof = Pick<
  PlatformDatasetKernelTransaction,
  "transactionId" | "dataset" | "operation" | "status" | "committedAt" | "source"
> & Partial<Pick<PlatformDatasetKernelTransaction, "tableId" | "recordId">>;

export type PlatformDatasetKernelLedgerActiveViewProof = Pick<
  PlatformDatasetKernelActiveView,
  "dataset" | "viewId" | "generatedAt"
> & Partial<Pick<
  PlatformDatasetKernelActiveView,
  "tableId" | "recordId" | "transactionId" | "transactionCommittedAt" | "coverage" | "rowCount" | "contentDigest" | "schemaDigest"
>>;

export type PlatformDatasetKernelLedgerSchemaGovernanceReference = Partial<Pick<
  PlatformDatasetKernelSchemaGovernance,
  "tableId" | "recordId" | "schemaDigest"
>>;

export type PlatformDatasetKernelLedgerLineageReference = Partial<Pick<
  PlatformDatasetKernelLineageContract,
  "tableId" | "recordId"
>>;

export interface PlatformDatasetKernelProjectionLedgerPayload {
  kind: "platform_dataset_kernel_write_projection_ledger_entry";
  provider: PlatformDatasetKernelTransactionProjectionReadModel["projectionPlan"]["provider"];
  projectionStatus: PlatformDatasetKernelTransactionProjectionReadModel["projectionPlan"]["status"];
  blockers: string[];
  /** The project status event verified when retiring an archived project projection. */
  projectArchiveEventId?: string;
  dataset: PlatformDatasetKernelTransaction["dataset"];
  transaction: PlatformDatasetKernelLedgerTransactionProof;
  activeView: PlatformDatasetKernelLedgerActiveViewProof;
  lineage: PlatformDatasetKernelLedgerLineageReference;
  schemaGovernance?: PlatformDatasetKernelLedgerSchemaGovernanceReference;
  rowEventCount: number;
  /** Fixed-size proof emitted by the current ledger protocol. */
  commitContract?: PlatformDatasetKernelTransactionCommitContract;
  /**
   * Legacy v1 rows embedded a second copy of the projection. New writes omit
   * it; the optional field remains only so retained historical rows can still
   * be read without rewriting immutable audit history.
   */
  writeProjection?: PlatformDatasetKernelTransactionProjectionReadModel;
}

export interface PlatformDatasetKernelProjectionPublishInventoryItem
  extends PlatformDatasetKernelProjectionPublishReceipt {
  health: "ready" | "attention";
  governedStatus?: PlatformDatasetKernelGovernedActiveViewReadStatus;
  readPlanAction?: PlatformDatasetKernelReadPlanAction;
  readPlanFailedProofStep?: PlatformDatasetKernelReadPlanProofStep;
  attentionReasons: string[];
  projectionStatus: PlatformDatasetKernelProjectionLedgerPayload["projectionStatus"];
  createdAt: string;
  createdBy?: string;
}

export type PlatformDatasetKernelReadPlanAction =
  | "serve_current_view"
  | "refresh_materialization"
  | "repair_projection"
  | "repair_governance"
  | "inspect_ledger";

export type PlatformDatasetKernelReadPlanProofStep =
  | "active_view"
  | "dataset_transaction"
  | "projection_ledger"
  | "schema_governance"
  | "lineage_contract"
  | "row_event"
  | "current_view";

export interface PlatformDatasetKernelProjectionPublishInventory {
  status: "ready" | "empty" | "attention";
  itemCount: number;
  readyCount: number;
  attentionCount: number;
  blockedCount: number;
  missingActiveViewCount: number;
  repairIntentCount: number;
  providerCounts: Partial<Record<PlatformDatasetKernelProjectionLedgerPayload["provider"], number>>;
  readPlanActionCounts: Partial<Record<PlatformDatasetKernelReadPlanAction, number>>;
  readPlanFailedProofStepCounts: Partial<Record<PlatformDatasetKernelReadPlanProofStep, number>>;
  repairIntents: PlatformDatasetKernelReadPlanRepairIntent[];
  items: PlatformDatasetKernelProjectionPublishInventoryItem[];
  coverage?: {
    proofMode: "governed-active-view" | "projection-head";
    scannedItems: number;
    complete: boolean;
    scanLimit?: number;
  };
}

export type PlatformDatasetKernelReadPlanRepairTarget =
  | "materialization"
  | "governance"
  | "ledger"
  | "projection";

export interface PlatformDatasetKernelReadPlanRepairIntent {
  kind: "platform_dataset_kernel_read_plan_repair_intent";
  action: Exclude<PlatformDatasetKernelReadPlanAction, "serve_current_view">;
  target: PlatformDatasetKernelReadPlanRepairTarget;
  priority: "normal" | "high";
  readPlanFailedProofStep?: PlatformDatasetKernelReadPlanProofStep;
  provider: PlatformDatasetKernelProjectionLedgerPayload["provider"];
  dataset: PlatformDatasetKernelProjectionLedgerPayload["dataset"];
  transactionId: string;
  ledgerTransactionId: string;
  governedStatus?: PlatformDatasetKernelGovernedActiveViewReadStatus;
  attentionReasons: string[];
}

export interface PlatformDatasetKernelPrimitiveRuntimeInventory {
  primitiveCounts: Record<PlatformDatasetKernelContractPrimitive, number>;
  activeViewCount: number;
  activeViews: PlatformDatasetKernelActiveViewInventoryItem[];
  publishInventory: PlatformDatasetKernelProjectionPublishInventory;
}

export interface PlatformDatasetKernelProjectionLedgerAppendResult {
  transaction?: PlatformPersistenceTransaction<PlatformDatasetKernelProjectionLedgerPayload>;
  activeView?: PlatformDatasetKernelActiveView;
  receipt?: PlatformDatasetKernelProjectionPublishReceipt;
  alreadyAppended?: boolean;
}
