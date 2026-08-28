import type {
  PlatformDatasetKernelRowEvent,
  PlatformDatasetKernelSchemaGovernance,
  PlatformDatasetKernelTransaction
} from "#shared/platform-dataset-kernel";
import {
  PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS,
  PLATFORM_DATASET_KERNEL_VERSION
} from "#shared/platform-dataset-kernel";
import type {
  PlatformDatasetKernelGovernedActiveViewReadStatus
} from "./platform_dataset_kernel_governed_read_status.js";

export function platformDatasetKernelGovernedRowEventProofStatus(input: {
  datasetTransaction: PlatformDatasetKernelTransaction;
  expectedCount: number;
  rowEvents: PlatformDatasetKernelRowEvent[];
  schemaGovernance: PlatformDatasetKernelSchemaGovernance;
}): Extract<
  PlatformDatasetKernelGovernedActiveViewReadStatus,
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
> | undefined {
  if (input.expectedCount > 0 && input.rowEvents.length === 0) return "missing_row_events";
  if (input.rowEvents.length !== input.expectedCount) return "row_event_count_mismatch";
  if (!platformDatasetKernelRowEventsHavePrimitiveIdentity(input.rowEvents, input.datasetTransaction)) {
    return "row_event_identity_mismatch";
  }
  if (!platformDatasetKernelRowEventsHaveSourceIdentity(input.rowEvents)) return "row_event_source_mismatch";
  if (!platformDatasetKernelRowEventsHavePayloadShape(input.rowEvents)) return "row_event_payload_mismatch";
  if (!platformDatasetKernelRowEventsHaveValidOperation(input.rowEvents)) return "row_event_operation_mismatch";
  if (!platformDatasetKernelRowEventsHaveSchemaGovernanceIdentity(input.rowEvents, input.schemaGovernance)) {
    return "row_event_schema_governance_mismatch";
  }
  if (!platformDatasetKernelRowEventsHaveContentDigest(input.rowEvents)) {
    return "row_event_content_digest_mismatch";
  }
  if (!platformDatasetKernelRowEventsHaveUniqueKeys(input.rowEvents)) return "row_event_key_mismatch";
  if (!platformDatasetKernelRowEventsHaveValidTemporalCursor(input.rowEvents, input.datasetTransaction)) {
    return "row_event_temporal_mismatch";
  }
  return undefined;
}

function platformDatasetKernelRowEventsHavePrimitiveIdentity(
  rowEvents: PlatformDatasetKernelRowEvent[],
  datasetTransaction: PlatformDatasetKernelTransaction
): boolean {
  return rowEvents.every((event) =>
    event.kernelVersion === PLATFORM_DATASET_KERNEL_VERSION &&
    event.tableId === PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.row_event &&
    Boolean(event.recordId?.trim()) &&
    Boolean(event.eventId?.trim()) &&
    Boolean(event.rowId?.trim()) &&
    event.transactionId === datasetTransaction.transactionId &&
    event.dataset?.datasetId === datasetTransaction.dataset.datasetId &&
    event.source?.provider === datasetTransaction.source.provider
  );
}

function platformDatasetKernelRowEventsHaveSourceIdentity(rowEvents: PlatformDatasetKernelRowEvent[]): boolean {
  return rowEvents.every((event) =>
    Boolean(event.source?.sourceId?.trim()) &&
    Boolean(event.source?.sourceSystem?.trim()) &&
    Boolean(event.source?.runId?.trim()) &&
    Boolean(event.sourcePrimaryKey?.trim())
  );
}

function platformDatasetKernelRowEventsHavePayloadShape(rowEvents: PlatformDatasetKernelRowEvent[]): boolean {
  return rowEvents.every((event) =>
    platformDatasetKernelPlainRecord(event.payload) &&
    platformDatasetKernelOptionalNonBlankString(event.searchText) &&
    Array.isArray(event.diagnostics) &&
    event.diagnostics.every((diagnostic) => typeof diagnostic === "string" && Boolean(diagnostic.trim()))
  );
}

function platformDatasetKernelPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function platformDatasetKernelOptionalNonBlankString(value: unknown): boolean {
  return value === undefined || (typeof value === "string" && Boolean(value.trim()));
}

function platformDatasetKernelRowEventsHaveValidOperation(rowEvents: PlatformDatasetKernelRowEvent[]): boolean {
  return rowEvents.every((event) => event.operation === "upsert" || event.operation === "delete");
}

function platformDatasetKernelRowEventsHaveSchemaGovernanceIdentity(
  rowEvents: PlatformDatasetKernelRowEvent[],
  schemaGovernance: PlatformDatasetKernelSchemaGovernance
): boolean {
  return rowEvents.every((event) => {
    const reference = event.schemaGovernanceReference;
    if (reference) {
      return reference.kind === "platform_dataset_kernel_schema_governance_reference" &&
        reference.tableId === PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.schema_governance &&
        Boolean(reference.recordId.trim()) &&
        reference.recordId === schemaGovernance.recordId &&
        reference.schemaDigest === schemaGovernance.schemaDigest;
    }
    return event.schemaGovernance?.tableId === PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.schema_governance &&
    Boolean(event.schemaGovernance.recordId?.trim()) &&
    event.schemaGovernance.schemaDigest === schemaGovernance.schemaDigest &&
    event.schemaGovernance.schemaVersion === schemaGovernance.schemaVersion &&
    event.schemaGovernance.fieldFingerprint === schemaGovernance.fieldFingerprint &&
    event.schemaGovernance.reviewState === schemaGovernance.reviewState &&
    event.schemaGovernance.changeStatus === schemaGovernance.changeStatus &&
      platformDatasetKernelEvidenceCloses(event.schemaGovernance.evidence);
  });
}

function platformDatasetKernelEvidenceCloses(evidence: string[] | undefined): boolean {
  if (!Array.isArray(evidence) || !evidence.length) return false;
  return evidence.every((item) => typeof item === "string" && Boolean(item.trim())) &&
    new Set(evidence).size === evidence.length;
}

function platformDatasetKernelRowEventsHaveContentDigest(rowEvents: PlatformDatasetKernelRowEvent[]): boolean {
  return rowEvents.every((event) => Boolean(event.contentDigest?.trim()));
}

function platformDatasetKernelRowEventsHaveUniqueKeys(rowEvents: PlatformDatasetKernelRowEvent[]): boolean {
  return platformDatasetKernelValuesAreUnique(rowEvents.map((event) => event.eventId)) &&
    platformDatasetKernelValuesAreUnique(rowEvents.map((event) => event.rowId)) &&
    platformDatasetKernelValuesAreUnique(rowEvents.map((event) => event.sourcePrimaryKey));
}

function platformDatasetKernelValuesAreUnique(values: Array<string | undefined>): boolean {
  const presentValues = values.filter((value): value is string => typeof value === "string" && value.trim().length > 0);
  return new Set(presentValues).size === presentValues.length;
}

function platformDatasetKernelRowEventsHaveValidTemporalCursor(
  rowEvents: PlatformDatasetKernelRowEvent[],
  datasetTransaction: PlatformDatasetKernelTransaction
): boolean {
  if (!platformDatasetKernelValidTemporalCursor(datasetTransaction.createdAt)) return false;
  if (!platformDatasetKernelValidTemporalCursor(datasetTransaction.committedAt)) return false;
  const transactionCreatedAt = datasetTransaction.createdAt;
  const transactionCommittedAt = datasetTransaction.committedAt;
  return rowEvents.every((event) => {
    if (!platformDatasetKernelValidTemporalCursor(event.committedAt)) return false;
    if (event.committedAt < transactionCreatedAt) return false;
    if (event.committedAt > transactionCommittedAt) return false;
    if (!platformDatasetKernelOptionalTemporalCursor(event.ingestedAt)) return false;
    if (!platformDatasetKernelOptionalTemporalCursor(event.deletedAt)) return false;
    return event.operation !== "delete" || Boolean(event.deletedAt?.trim());
  });
}

function platformDatasetKernelValidTemporalCursor(cursor: string | undefined): cursor is string {
  return typeof cursor === "string" && cursor.length > 0 && !Number.isNaN(Date.parse(cursor));
}

function platformDatasetKernelOptionalTemporalCursor(cursor: string | undefined): boolean {
  return cursor === undefined || platformDatasetKernelValidTemporalCursor(cursor);
}
