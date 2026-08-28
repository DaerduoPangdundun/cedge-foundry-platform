import type {
  PlatformDatasetKernelActiveView,
  PlatformDatasetKernelRowEvent,
  PlatformDatasetKernelSchemaGovernance,
  PlatformDatasetKernelTransaction
} from "#shared/platform-dataset-kernel";
import { PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS } from "#shared/platform-dataset-kernel";
import type {
  PlatformDatasetKernelGovernedActiveViewReadStatus
} from "./platform_dataset_kernel_governed_read_status.js";

export function platformDatasetKernelGovernedSchemaClosureStatus(input: {
  activeView: PlatformDatasetKernelActiveView;
  datasetTransaction: PlatformDatasetKernelTransaction;
  rowEvents: PlatformDatasetKernelRowEvent[];
  schemaGovernance: PlatformDatasetKernelSchemaGovernance;
}): Extract<
  PlatformDatasetKernelGovernedActiveViewReadStatus,
  | "schema_digest_mismatch"
  | "schema_version_mismatch"
  | "schema_fingerprint_mismatch"
  | "schema_review_state_mismatch"
  | "schema_change_status_mismatch"
  | "schema_evidence_mismatch"
> | undefined {
  const schemaDigest = input.schemaGovernance.schemaDigest;
  if (
    schemaDigest &&
    (
      input.activeView.schemaDigest !== schemaDigest ||
      input.datasetTransaction.schemaGovernance?.schemaDigest !== schemaDigest ||
      input.rowEvents.some((event) =>
        event.schemaGovernance?.schemaDigest !== schemaDigest &&
        !platformDatasetKernelRowEventSchemaCloses(event, input.schemaGovernance)
      )
    )
  ) {
    return "schema_digest_mismatch";
  }
  if (!platformDatasetKernelSchemaVersionCloses(input)) return "schema_version_mismatch";
  if (!platformDatasetKernelSchemaFingerprintCloses(input)) return "schema_fingerprint_mismatch";
  if (!platformDatasetKernelSchemaReviewStateCloses(input)) return "schema_review_state_mismatch";
  if (!platformDatasetKernelSchemaChangeStatusCloses(input)) return "schema_change_status_mismatch";
  if (!platformDatasetKernelSchemaEvidenceCloses(input)) return "schema_evidence_mismatch";
  return undefined;
}

function platformDatasetKernelSchemaVersionCloses(input: {
  datasetTransaction: PlatformDatasetKernelTransaction;
  rowEvents: PlatformDatasetKernelRowEvent[];
  schemaGovernance: PlatformDatasetKernelSchemaGovernance;
}): boolean {
  const schemaVersion = input.schemaGovernance.schemaVersion;
  return Boolean(schemaVersion?.trim()) &&
    input.datasetTransaction.schemaGovernance?.schemaVersion === schemaVersion &&
    input.rowEvents.every((event) =>
      platformDatasetKernelRowEventSchemaCloses(event, input.schemaGovernance) ||
      event.schemaGovernance?.schemaVersion === schemaVersion
    );
}

function platformDatasetKernelSchemaFingerprintCloses(input: {
  datasetTransaction: PlatformDatasetKernelTransaction;
  rowEvents: PlatformDatasetKernelRowEvent[];
  schemaGovernance: PlatformDatasetKernelSchemaGovernance;
}): boolean {
  const fieldFingerprint = input.schemaGovernance.fieldFingerprint;
  return Boolean(fieldFingerprint?.trim()) &&
    input.datasetTransaction.schemaGovernance?.fieldFingerprint === fieldFingerprint &&
    input.rowEvents.every((event) =>
      platformDatasetKernelRowEventSchemaCloses(event, input.schemaGovernance) ||
      event.schemaGovernance?.fieldFingerprint === fieldFingerprint
    );
}

function platformDatasetKernelSchemaReviewStateCloses(input: {
  datasetTransaction: PlatformDatasetKernelTransaction;
  rowEvents: PlatformDatasetKernelRowEvent[];
  schemaGovernance: PlatformDatasetKernelSchemaGovernance;
}): boolean {
  const reviewState = input.schemaGovernance.reviewState;
  return Boolean(reviewState?.trim()) &&
    input.datasetTransaction.schemaGovernance?.reviewState === reviewState &&
    input.rowEvents.every((event) =>
      platformDatasetKernelRowEventSchemaCloses(event, input.schemaGovernance) ||
      event.schemaGovernance?.reviewState === reviewState
    );
}

function platformDatasetKernelSchemaChangeStatusCloses(input: {
  datasetTransaction: PlatformDatasetKernelTransaction;
  rowEvents: PlatformDatasetKernelRowEvent[];
  schemaGovernance: PlatformDatasetKernelSchemaGovernance;
}): boolean {
  const changeStatus = input.schemaGovernance.changeStatus;
  return Boolean(changeStatus?.trim()) &&
    input.datasetTransaction.schemaGovernance?.changeStatus === changeStatus &&
    input.rowEvents.every((event) =>
      platformDatasetKernelRowEventSchemaCloses(event, input.schemaGovernance) ||
      event.schemaGovernance?.changeStatus === changeStatus
    );
}

function platformDatasetKernelRowEventSchemaCloses(
  event: PlatformDatasetKernelRowEvent,
  schemaGovernance: PlatformDatasetKernelSchemaGovernance
): boolean {
  const reference = event.schemaGovernanceReference;
  if (!reference) return false;
  return reference.kind === "platform_dataset_kernel_schema_governance_reference" &&
    reference.tableId === PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.schema_governance &&
    Boolean(reference.recordId.trim()) &&
    reference.recordId === schemaGovernance.recordId &&
    reference.schemaDigest === schemaGovernance.schemaDigest;
}

function platformDatasetKernelSchemaEvidenceCloses(input: {
  datasetTransaction: PlatformDatasetKernelTransaction;
  schemaGovernance: PlatformDatasetKernelSchemaGovernance;
}): boolean {
  return platformDatasetKernelEvidenceMatches(
    input.datasetTransaction.schemaGovernance?.evidence,
    input.schemaGovernance.evidence
  );
}

function platformDatasetKernelEvidenceMatches(actual: string[] | undefined, expected: string[]): boolean {
  if (!Array.isArray(actual)) return false;
  if (!platformDatasetKernelEvidenceCloses(actual)) return false;
  return actual.length === expected.length &&
    expected.every((item) => actual.includes(item));
}

function platformDatasetKernelEvidenceCloses(evidence: string[] | undefined): boolean {
  if (!Array.isArray(evidence) || !evidence.length) return false;
  return evidence.every((item) => typeof item === "string" && Boolean(item.trim())) &&
    new Set(evidence).size === evidence.length;
}
