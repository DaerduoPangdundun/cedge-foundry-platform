import { createHash } from "node:crypto";
import {
  PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS,
  platformDatasetKernelObjectReplayContractMetadata,
  platformDatasetKernelPrimitiveRecordId,
  type PlatformDatasetKernelDatasetRef,
  type PlatformDatasetKernelLineageContract,
  type PlatformDatasetKernelHistoricalWriteContract,
  type PlatformDatasetKernelProvider,
  type PlatformDatasetKernelRowEvent,
  type PlatformDatasetKernelSourceRef,
  type PlatformDatasetKernelTransaction
} from "#shared/platform-dataset-kernel";
import type { PlatformObjectIndexObjectRef } from "../index/platform_object_index_persistence.js";
import type { PlatformObjectRecord } from "#shared/objects";
import type { PlatformPersistenceWriteOperation } from "../../../core/persistence/platform_persistence_service.js";
import { platformDatasetKernelHistoricalPrimitiveWriteOperation } from "../../../core/persistence/platform_dataset_kernel_historical_primitive_writer.js";
import type { PlatformTenantScope } from "../../tenancy/platform_tenant_scope.js";

export interface PlatformObjectEventReplayHistoricalLedgerInput extends PlatformTenantScope {
  contract: PlatformObjectEventReplayHistoricalLedgerContract;
  namespace: string;
  projectId: string;
  objectSetId: string;
  objectTypeId: string;
  replayAt: string;
  transactionId: string;
  snapshotId: string;
  baseSnapshotId: string;
  planDigest: string;
  rollbackAnchorDigest: string;
  approvalId: string;
  actor: string;
  objects: PlatformObjectRecord[];
  deletedRefs: PlatformObjectIndexObjectRef[];
}

/** Fully resolved runtime identity. No field has a worker-side default. */
export type PlatformObjectEventReplayHistoricalLedgerContract = PlatformDatasetKernelHistoricalWriteContract;

export interface PlatformObjectEventReplayHistoricalLedgerReceipt {
  kind: "platform_dataset_kernel_historical_transaction_receipt";
  provider: PlatformDatasetKernelProvider;
  dataset: PlatformDatasetKernelDatasetRef;
  transactionId: string;
  rowEventCount: number;
  activeViewChanged: false;
  planDigest: string;
  rollbackAnchorDigest: string;
  snapshotId: string;
}

interface HistoricalLedgerPayload {
  kind: "platform_dataset_kernel_historical_projection_ledger_entry";
  provider: PlatformDatasetKernelProvider;
  dataset: PlatformDatasetKernelDatasetRef;
  transaction: PlatformDatasetKernelTransaction;
  rowEventCount: number;
  replayAt: string;
  snapshotId: string;
  baseSnapshotId: string;
  planDigest: string;
  rollbackAnchorDigest: string;
  approvalId: string;
  activeViewChanged: false;
}

export function platformObjectEventReplayHistoricalLedgerOperations(
  input: PlatformObjectEventReplayHistoricalLedgerInput
): { operations: PlatformPersistenceWriteOperation[]; receipt: PlatformObjectEventReplayHistoricalLedgerReceipt } {
  assertHistoricalLedgerInput(input);
  const { contract } = input;
  const dataset = contract.dataset;
  const source: PlatformDatasetKernelSourceRef = {
    provider: contract.provider,
    sourceId: input.snapshotId,
    sourceInstanceId: input.baseSnapshotId,
    sourceSystem: contract.sourceSystem,
    runId: input.transactionId
  };
  const lineage: PlatformDatasetKernelLineageContract = {
    tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.lineage_contract,
    upstream: [source],
    downstream: [dataset],
    evidence: [
      `planDigest=${input.planDigest}`,
      `rollbackAnchorDigest=${input.rollbackAnchorDigest}`,
      `approvalId=${input.approvalId}`,
      `baseSnapshotId=${input.baseSnapshotId}`,
      contract.diagnostics.lineageEvidence
    ]
  };
  lineage.recordId = platformDatasetKernelPrimitiveRecordId("lineage_contract", lineage);
  const rowEvents = historicalRowEvents(input, dataset, source, lineage);
  const transaction: PlatformDatasetKernelTransaction = {
    kernelVersion: platformDatasetKernelObjectReplayContractMetadata().contractVersion,
    tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction,
    transactionId: input.transactionId,
    dataset,
    operation: "append",
    status: "committed",
    createdAt: input.replayAt,
    committedAt: input.replayAt,
    actor: input.actor,
    source,
    metrics: { rowCount: rowEvents.length },
    lineage
  };
  transaction.recordId = platformDatasetKernelPrimitiveRecordId("dataset_transaction", transaction);
  const payload: HistoricalLedgerPayload = {
    kind: "platform_dataset_kernel_historical_projection_ledger_entry",
    provider: contract.provider,
    dataset,
    transaction,
    rowEventCount: rowEvents.length,
    replayAt: input.replayAt,
    snapshotId: input.snapshotId,
    baseSnapshotId: input.baseSnapshotId,
    planDigest: input.planDigest,
    rollbackAnchorDigest: input.rollbackAnchorDigest,
    approvalId: input.approvalId,
    activeViewChanged: false
  };
  const common = {
    namespace: input.namespace,
    organizationId: input.organizationId,
    spaceId: input.spaceId
  };
  const operations: PlatformPersistenceWriteOperation[] = [
    {
      kind: "transaction.append",
      transaction: {
        ...common,
        area: contract.persistence.area,
        stream: contract.persistence.transactionStream,
        transactionId: input.transactionId,
        transactionType: "APPEND",
        subjectId: input.objectSetId,
        payload,
        createdAt: input.replayAt,
        createdBy: input.actor
      }
    },
    platformDatasetKernelHistoricalPrimitiveWriteOperation(common, contract.persistence.area, "dataset_transaction", transaction, transaction.recordId!, input.replayAt),
    ...rowEvents.map((event) => platformDatasetKernelHistoricalPrimitiveWriteOperation(common, contract.persistence.area, "row_event", event, event.recordId!, input.replayAt)),
    platformDatasetKernelHistoricalPrimitiveWriteOperation(common, contract.persistence.area, "lineage_contract", lineage, lineage.recordId!, input.replayAt),
    {
      kind: "event.append",
      event: {
        ...common,
        area: contract.persistence.area,
        eventType: contract.persistence.committedEventType,
        recordId: input.transactionId,
        payload: { ...payload, transaction }
      }
    }
  ];
  return {
    operations,
    receipt: {
      kind: "platform_dataset_kernel_historical_transaction_receipt",
      provider: contract.provider,
      dataset,
      transactionId: input.transactionId,
      rowEventCount: rowEvents.length,
      activeViewChanged: false,
      planDigest: input.planDigest,
      rollbackAnchorDigest: input.rollbackAnchorDigest,
      snapshotId: input.snapshotId
    }
  };
}

function historicalRowEvents(
  input: PlatformObjectEventReplayHistoricalLedgerInput,
  dataset: PlatformDatasetKernelDatasetRef,
  source: PlatformDatasetKernelSourceRef,
  lineage: PlatformDatasetKernelLineageContract
): PlatformDatasetKernelRowEvent[] {
  const upsertKeys = new Set(input.objects.map(objectKey));
  const events = input.objects.map((record) => rowEvent(input, dataset, source, lineage, record, "upsert"));
  for (const ref of input.deletedRefs) {
    if (!upsertKeys.has(objectKey(ref))) events.push(rowEvent(input, dataset, source, lineage, ref, "delete"));
  }
  return events.sort((left, right) => left.rowId.localeCompare(right.rowId));
}

function rowEvent(
  input: PlatformObjectEventReplayHistoricalLedgerInput,
  dataset: PlatformDatasetKernelDatasetRef,
  source: PlatformDatasetKernelSourceRef,
  lineage: PlatformDatasetKernelLineageContract,
  value: PlatformObjectRecord | PlatformObjectIndexObjectRef,
  operation: "upsert" | "delete"
): PlatformDatasetKernelRowEvent {
  const rowId = objectKey(value);
  const payload = "properties" in value
    ? { objectTypeId: value.objectTypeId, objectId: value.objectId, displayName: value.displayName, properties: value.properties, source: value.source }
    : { objectTypeId: value.objectTypeId, objectId: value.objectId, deleted: true };
  const event: PlatformDatasetKernelRowEvent = {
    kernelVersion: platformDatasetKernelObjectReplayContractMetadata().contractVersion,
    tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.row_event,
    eventId: `${input.transactionId}:${digest(rowId)}`,
    rowId,
    dataset,
    operation,
    transactionId: input.transactionId,
    sourcePrimaryKey: value.objectId,
    contentDigest: digest(payload),
    payload,
    committedAt: input.replayAt,
    ingestedAt: input.replayAt,
    ...(operation === "delete" ? { deletedAt: input.replayAt } : {}),
    diagnostics: [input.contract.diagnostics.rowEvent],
    source,
    lineage
  };
  event.recordId = platformDatasetKernelPrimitiveRecordId("row_event", event);
  return event;
}

function assertHistoricalLedgerInput(input: PlatformObjectEventReplayHistoricalLedgerInput): void {
  const contract = input.contract;
  for (const [key, value] of Object.entries({
    namespace: input.namespace, projectId: input.projectId, objectSetId: input.objectSetId,
    objectTypeId: input.objectTypeId, transactionId: input.transactionId, snapshotId: input.snapshotId,
    baseSnapshotId: input.baseSnapshotId, planDigest: input.planDigest,
    rollbackAnchorDigest: input.rollbackAnchorDigest, approvalId: input.approvalId, actor: input.actor,
    provider: contract.provider, datasetId: contract.dataset.datasetId,
    sourceSystem: contract.sourceSystem, persistenceArea: contract.persistence.area,
    transactionStream: contract.persistence.transactionStream,
    committedEventType: contract.persistence.committedEventType,
    lineageEvidence: contract.diagnostics.lineageEvidence,
    rowEventDiagnostic: contract.diagnostics.rowEvent,
    activeViewUnchangedDiagnostic: contract.diagnostics.activeViewUnchanged
  })) {
    if (!value.trim()) throw new Error(`historical Dataset Kernel ledger ${key} is required`);
  }
  if (
    contract.dataset.projectId !== input.projectId ||
    contract.dataset.resourceId !== input.objectSetId ||
    contract.dataset.objectTypeId !== input.objectTypeId ||
    !contract.dataset.resourceType?.trim()
  ) throw new Error("historical Dataset Kernel ledger contract does not match replay scope");
  if (Number.isNaN(Date.parse(input.replayAt))) throw new Error("historical Dataset Kernel ledger replayAt is invalid");
  const keys = [...input.objects.map(objectKey), ...input.deletedRefs.map(objectKey)];
  if (new Set(keys).size !== keys.length) throw new Error("historical Dataset Kernel ledger contains duplicate object refs");
}

function objectKey(value: { objectTypeId: string; objectId: string }): string {
  return `${value.objectTypeId}:${value.objectId}`;
}

function digest(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}
