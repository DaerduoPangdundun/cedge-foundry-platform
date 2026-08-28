import type {
  PlatformDatasetKernelActiveView,
  PlatformDatasetKernelRowEvent,
  PlatformDatasetKernelSchemaGovernance,
  PlatformDatasetKernelTransaction
} from "./platform_dataset_kernel_core.js";
import { PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS } from "./platform_dataset_kernel_core.js";
import { platformDatasetKernelPrimitiveTableBlockers as primitiveTableBlockers } from "./platform_dataset_kernel_transaction_identity.js";
import {
  platformDatasetKernelEvidencePresenceBlockers as evidencePresenceBlockers,
  platformDatasetKernelEvidenceValueBlockers as evidenceValueBlockers
} from "./platform_dataset_kernel_transaction_proofs.js";
import {
  platformDatasetKernelPlainRelationReady,
  platformDatasetKernelSchemaGovernanceRelation as schemaGovernanceRelation,
  platformDatasetKernelSchemaGovernanceRelationBlockers as schemaGovernanceRelationBlockers
} from "./platform_dataset_kernel_transaction_relations.js";
import { platformDatasetKernelNonBlankString as nonBlankString } from "./platform_dataset_kernel_transaction_values.js";

const PLATFORM_DATASET_KERNEL_SCHEMA_CHANGE_STATUSES = new Set(["first_seen", "unchanged", "changed"]);

export function platformDatasetKernelSchemaGovernanceBlockers(
  input: {
    schemaGovernance?: PlatformDatasetKernelSchemaGovernance;
    transaction: PlatformDatasetKernelTransaction;
    rowEvents: PlatformDatasetKernelRowEvent[];
    activeView: PlatformDatasetKernelActiveView;
  },
  options: { activeViewRelationValid?: boolean } = {}
): string[] {
  if (!input.schemaGovernance) return [];
  if (!platformDatasetKernelPlainRelationReady(input.schemaGovernance)) return ["schema_governance_invalid"];
  const schemaGovernance = input.schemaGovernance;
  const schemaDigest = schemaGovernance.schemaDigest;
  if (!nonBlankString(schemaDigest)) return ["schema_governance_digest_missing"];
  const transactionSchemaGovernance = schemaGovernanceRelation(input.transaction.schemaGovernance);
  return [
    ...primitiveTableBlockers(schemaGovernance.tableId, PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.schema_governance, "schema_governance_table_id_invalid"),
    ...(nonBlankString(schemaGovernance.recordId) ? [] : ["schema_governance_record_id_missing"]),
    ...platformDatasetKernelSchemaGovernanceColumnBlockers(schemaGovernance),
    ...evidencePresenceBlockers(schemaGovernance.evidence, "schema_governance_evidence_missing"),
    ...evidenceValueBlockers(
      schemaGovernance.evidence,
      "schema_governance_evidence_blank",
      "schema_governance_evidence_duplicate"
    ),
    ...schemaGovernanceRelationBlockers(
      input.transaction.schemaGovernance,
      "schema_governance_transaction_invalid"
    ),
    ...(platformDatasetKernelSchemaGovernanceMissingOrDigestMismatch(input.transaction.schemaGovernance, schemaDigest)
      ? ["schema_governance_transaction_mismatch"]
      : []),
    ...platformDatasetKernelSchemaGovernanceEvidenceBlockers(
      transactionSchemaGovernance,
      schemaDigest,
      "schema_governance_transaction_evidence_missing"
    ),
    ...platformDatasetKernelSchemaGovernanceEvidenceValueBlockers(
      transactionSchemaGovernance,
      schemaDigest,
      "schema_governance_transaction_evidence_blank",
      "schema_governance_transaction_evidence_duplicate"
    ),
    ...platformDatasetKernelSchemaGovernancePrimitiveIdentityBlockers(
      transactionSchemaGovernance,
      schemaDigest,
      "schema_governance_transaction_table_id_invalid",
      "schema_governance_transaction_record_id_missing"
    ),
    ...platformDatasetKernelSchemaGovernanceColumnClosureBlockers(
      transactionSchemaGovernance,
      schemaGovernance,
      "schema_governance_transaction"
    ),
    ...(options.activeViewRelationValid === false
      ? []
      : input.activeView.schemaDigest === schemaDigest
      ? []
      : ["schema_governance_active_view_mismatch"]),
    ...input.rowEvents.flatMap((event) => {
      const reference = event.schemaGovernanceReference;
      if (!reference) return [];
      return [
        ...(reference.kind === "platform_dataset_kernel_schema_governance_reference"
          ? []
          : [`schema_governance_row_event_reference_kind_invalid:${event.eventId}`]),
        ...(reference.tableId === PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.schema_governance
          ? []
          : [`schema_governance_row_event_reference_table_id_invalid:${event.eventId}`]),
        ...(nonBlankString(reference.recordId) && reference.recordId === schemaGovernance.recordId
          ? []
          : [`schema_governance_row_event_reference_record_id_mismatch:${event.eventId}`]),
        ...(nonBlankString(reference.schemaDigest) && reference.schemaDigest === schemaDigest
          ? []
          : [`schema_governance_row_event_reference_digest_mismatch:${event.eventId}`])
      ];
    }),
    ...input.rowEvents.flatMap((event) =>
      event.schemaGovernanceReference === undefined
        ? schemaGovernanceRelationBlockers(
            event.schemaGovernance,
            `schema_governance_row_event_invalid:${event.eventId}`
          )
        : []
    ),
    ...input.rowEvents.flatMap((event) =>
      event.schemaGovernanceReference === undefined
        && platformDatasetKernelSchemaGovernanceMissingOrDigestMismatch(event.schemaGovernance, schemaDigest)
        ? [`schema_governance_row_event_mismatch:${event.eventId}`]
        : []
    ),
    ...input.rowEvents.flatMap((event) =>
      event.schemaGovernanceReference === undefined
        ? platformDatasetKernelSchemaGovernanceEvidenceBlockers(
            schemaGovernanceRelation(event.schemaGovernance),
            schemaDigest,
            `schema_governance_row_event_evidence_missing:${event.eventId}`
          )
        : []
    ),
    ...input.rowEvents.flatMap((event) =>
      event.schemaGovernanceReference === undefined
        ? platformDatasetKernelSchemaGovernanceEvidenceValueBlockers(
            schemaGovernanceRelation(event.schemaGovernance),
            schemaDigest,
            `schema_governance_row_event_evidence_blank:${event.eventId}`,
            `schema_governance_row_event_evidence_duplicate:${event.eventId}`
          )
        : []
    ),
    ...input.rowEvents.flatMap((event) =>
      event.schemaGovernanceReference === undefined
        ? platformDatasetKernelSchemaGovernancePrimitiveIdentityBlockers(
            schemaGovernanceRelation(event.schemaGovernance),
            schemaDigest,
            `schema_governance_row_event_table_id_invalid:${event.eventId}`,
            `schema_governance_row_event_record_id_missing:${event.eventId}`
          )
        : []
    ),
    ...input.rowEvents.flatMap((event) =>
      event.schemaGovernanceReference === undefined
        ? platformDatasetKernelSchemaGovernanceColumnClosureBlockers(
            schemaGovernanceRelation(event.schemaGovernance),
            schemaGovernance,
            "schema_governance_row_event",
            event.eventId
          )
        : []
    )
  ];
}

export function platformDatasetKernelSchemaGovernanceColumnBlockers(
  governance: PlatformDatasetKernelSchemaGovernance
): string[] {
  return [
    ...(nonBlankString(governance.schemaVersion) ? [] : ["schema_governance_schema_version_missing"]),
    ...(nonBlankString(governance.fieldFingerprint) ? [] : ["schema_governance_field_fingerprint_missing"]),
    ...(nonBlankString(governance.reviewState) ? [] : ["schema_governance_review_state_missing"]),
    ...schemaGovernanceChangeStatusBlockers(governance.changeStatus)
  ];
}

export function platformDatasetKernelSchemaGovernanceMissingOrDigestMismatch(
  governance: unknown,
  schemaDigest: string
): boolean {
  const relation = schemaGovernanceRelation(governance);
  if (governance !== undefined && !relation) return false;
  return relation?.schemaDigest !== schemaDigest;
}

export function platformDatasetKernelSchemaGovernanceEvidenceBlockers(
  governance: PlatformDatasetKernelSchemaGovernance | undefined,
  schemaDigest: string,
  blocker: string
): string[] {
  return governance?.schemaDigest === schemaDigest
    ? evidencePresenceBlockers(governance.evidence, blocker)
    : [];
}

export function platformDatasetKernelSchemaGovernanceEvidenceValueBlockers(
  governance: PlatformDatasetKernelSchemaGovernance | undefined,
  schemaDigest: string,
  blankBlocker: string,
  duplicateBlocker: string
): string[] {
  return governance?.schemaDigest === schemaDigest
    ? evidenceValueBlockers(governance.evidence, blankBlocker, duplicateBlocker)
    : [];
}

export function platformDatasetKernelSchemaGovernancePrimitiveIdentityBlockers(
  governance: PlatformDatasetKernelSchemaGovernance | undefined,
  schemaDigest: string,
  tableBlocker: string,
  recordBlocker: string
): string[] {
  if (governance?.schemaDigest !== schemaDigest) return [];
  return [
    ...(governance.tableId === PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.schema_governance
      ? []
      : [`${tableBlocker}:${String(governance.tableId)}`]),
    ...(nonBlankString(governance.recordId) ? [] : [recordBlocker])
  ];
}

function platformDatasetKernelSchemaGovernanceColumnClosureBlockers(
  governance: PlatformDatasetKernelSchemaGovernance | undefined,
  expected: PlatformDatasetKernelSchemaGovernance,
  blockerPrefix: string,
  subjectId?: string
): string[] {
  if (!governance || governance.schemaDigest !== expected.schemaDigest) return [];
  if (platformDatasetKernelSchemaGovernanceColumnBlockers(expected).length) return [];
  const blocker = (column: string) => subjectId
    ? `${blockerPrefix}_${column}_mismatch:${subjectId}`
    : `${blockerPrefix}_${column}_mismatch`;
  return [
    ...(governance.schemaVersion === expected.schemaVersion ? [] : [blocker("schema_version")]),
    ...(governance.fieldFingerprint === expected.fieldFingerprint ? [] : [blocker("field_fingerprint")]),
    ...(governance.reviewState === expected.reviewState ? [] : [blocker("review_state")]),
    ...(governance.changeStatus === expected.changeStatus ? [] : [blocker("change_status")])
  ];
}

function schemaGovernanceChangeStatusBlockers(
  changeStatus: PlatformDatasetKernelSchemaGovernance["changeStatus"] | string | undefined
): string[] {
  if (!nonBlankString(changeStatus)) return ["schema_governance_change_status_missing"];
  return PLATFORM_DATASET_KERNEL_SCHEMA_CHANGE_STATUSES.has(changeStatus)
    ? []
    : [`schema_governance_change_status_invalid:${changeStatus}`];
}
