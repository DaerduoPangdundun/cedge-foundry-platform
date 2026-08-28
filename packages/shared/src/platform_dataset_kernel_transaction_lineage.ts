import type {
  PlatformDatasetKernelDatasetRef,
  PlatformDatasetKernelLineageContract,
  PlatformDatasetKernelRowEvent,
  PlatformDatasetKernelSourceRef,
  PlatformDatasetKernelTransaction
} from "./platform_dataset_kernel_core.js";
import { PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS } from "./platform_dataset_kernel_core.js";
import {
  platformDatasetKernelLineageFromKernelMetadata,
  platformDatasetKernelLineageFromDataset
} from "./platform_dataset_kernel_runtime.js";
import {
  platformDatasetKernelDatasetHasIdentity as datasetHasIdentity,
  platformDatasetKernelLineageIncludesDataset as lineageIncludesDataset,
  platformDatasetKernelLineageRefCollectionBlockers as lineageRefCollectionBlockers,
  platformDatasetKernelLineageRefCollectionsReady as lineageRefCollectionsReady,
  platformDatasetKernelLineageRefDuplicateBlockers as lineageRefDuplicateBlockers,
  platformDatasetKernelLineageRefDuplicateBlockersFor as lineageRefDuplicateBlockersFor,
  platformDatasetKernelLineageRefIdentityBlockers as lineageRefIdentityBlockers,
  platformDatasetKernelLineageRefIdentityBlockersFor as lineageRefIdentityBlockersFor,
  platformDatasetKernelLineageUpstreamRefs as lineageUpstreamRefs,
  platformDatasetKernelSourceCoversSource as sourceCoversSource,
  platformDatasetKernelSourceHasIdentity as sourceHasIdentity
} from "./platform_dataset_kernel_transaction_lineage_refs.js";
import {
  platformDatasetKernelEvidencePresenceBlockers as evidencePresenceBlockers,
  platformDatasetKernelEvidenceValueBlockers as evidenceValueBlockers
} from "./platform_dataset_kernel_transaction_proofs.js";
import {
  platformDatasetKernelLineageRelation as lineageRelation,
  platformDatasetKernelLineageRelationBlockers as lineageRelationBlockers,
  platformDatasetKernelPlainRelationReady,
} from "./platform_dataset_kernel_transaction_relations.js";
import { platformDatasetKernelPrimitiveTableBlockers as primitiveTableBlockers } from "./platform_dataset_kernel_transaction_identity.js";
import { platformDatasetKernelNonBlankString as nonBlankString } from "./platform_dataset_kernel_transaction_values.js";

export function platformDatasetKernelLineageBlockers(
  input: {
    transaction: PlatformDatasetKernelTransaction;
    rowEvents: PlatformDatasetKernelRowEvent[];
    lineage: PlatformDatasetKernelLineageContract;
  }
): string[] {
  if (!platformDatasetKernelPlainRelationReady(input.lineage)) return ["lineage_invalid"];
  const transactionLineage = lineageRelation(input.transaction.lineage);
  return [
    ...primitiveTableBlockers(input.lineage.tableId, PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.lineage_contract, "lineage_table_id_invalid"),
    ...(nonBlankString(input.lineage.recordId) ? [] : ["lineage_record_id_missing"]),
    ...lineageRelationBlockers(input.transaction.lineage, "lineage_transaction_invalid"),
    ...lineagePrimitiveIdentityBlockers(
      transactionLineage,
      "lineage_transaction_table_id_invalid",
      "lineage_transaction_record_id_missing"
    ),
    ...lineageEvidenceValueBlockers(
      transactionLineage,
      "lineage_transaction_evidence_blank",
      "lineage_transaction_evidence_duplicate"
    ),
    ...lineageAttachmentRefBlockers(
      transactionLineage,
      input.transaction.dataset,
      input.transaction.source,
      "lineage_transaction"
    ),
    ...input.rowEvents.flatMap((event) =>
      lineageRelationBlockers(event.lineage, `lineage_row_event_invalid:${event.eventId}`)
    ),
    ...input.rowEvents.flatMap((event) =>
      lineagePrimitiveIdentityBlockers(
        lineageRelation(event.lineage),
        `lineage_row_event_table_id_invalid:${event.eventId}`,
        `lineage_row_event_record_id_missing:${event.eventId}`
      )
    ),
    ...input.rowEvents.flatMap((event) =>
      lineageEvidenceValueBlockers(
        lineageRelation(event.lineage),
        `lineage_row_event_evidence_blank:${event.eventId}`,
        `lineage_row_event_evidence_duplicate:${event.eventId}`
      )
    ),
    ...input.rowEvents.flatMap((event) =>
      lineageAttachmentRefBlockers(
        lineageRelation(event.lineage),
        event.dataset,
        event.source,
        "lineage_row_event",
        event.eventId
      )
    ),
    ...lineageRefCollectionBlockers(input.lineage, "lineage_upstream_invalid", "lineage_downstream_invalid"),
    ...lineageRefIdentityBlockers(input.lineage),
    ...lineageRefDuplicateBlockers(input.lineage),
    ...(datasetHasIdentity(input.transaction.dataset)
      && Array.isArray(input.lineage.downstream)
      && !lineageIncludesDataset(input.lineage, input.transaction.dataset)
      ? ["lineage_downstream_missing"]
      : []),
    ...(Array.isArray(input.lineage.upstream) && !lineageUpstreamRefs(input.lineage).length
      ? ["lineage_upstream_missing"]
      : []),
    ...evidencePresenceBlockers(input.lineage.evidence, "lineage_evidence_missing"),
    ...evidenceValueBlockers(input.lineage.evidence, "lineage_evidence_blank", "lineage_evidence_duplicate"),
    ...lineageTransactionSourceBlockers(input)
  ];
}

export function platformDatasetKernelProjectionLineage(
  input: { transaction: PlatformDatasetKernelTransaction; rowEvents: PlatformDatasetKernelRowEvent[] }
): PlatformDatasetKernelLineageContract {
  return platformDatasetKernelTransactionLineage(input.transaction);
}

function lineagePrimitiveIdentityBlockers(
  lineage: PlatformDatasetKernelLineageContract | undefined,
  tableBlocker: string,
  recordBlocker: string
): string[] {
  if (!lineage) return [];
  return [
    ...primitiveTableBlockers(lineage.tableId, PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.lineage_contract, tableBlocker),
    ...(nonBlankString(lineage.recordId) ? [] : [recordBlocker])
  ];
}

function lineageEvidenceValueBlockers(
  lineage: PlatformDatasetKernelLineageContract | undefined,
  blankBlocker: string,
  duplicateBlocker: string
): string[] {
  return lineage ? evidenceValueBlockers(lineage.evidence, blankBlocker, duplicateBlocker) : [];
}

function lineageAttachmentRefBlockers(
  lineage: PlatformDatasetKernelLineageContract | undefined,
  dataset: PlatformDatasetKernelDatasetRef,
  source: PlatformDatasetKernelSourceRef,
  blockerPrefix: string,
  scope?: string
): string[] {
  if (!lineage) return [];
  const scoped = (blocker: string) => scope ? `${blocker}:${scope}` : blocker;
  return [
    ...lineageRefCollectionBlockers(
      lineage,
      scoped(`${blockerPrefix}_upstream_invalid`),
      scoped(`${blockerPrefix}_downstream_invalid`)
    ),
    ...lineageRefIdentityBlockersFor(lineage, {
      upstreamProvider: scoped(`${blockerPrefix}_upstream_provider_missing`),
      upstreamSourceId: scoped(`${blockerPrefix}_upstream_source_id_missing`),
      upstreamSourceSystem: scoped(`${blockerPrefix}_upstream_source_system_missing`),
      upstreamSourceInstanceId: scoped(`${blockerPrefix}_upstream_source_instance_id_invalid`),
      upstreamMirrorId: scoped(`${blockerPrefix}_upstream_mirror_id_invalid`),
      upstreamRunId: scoped(`${blockerPrefix}_upstream_run_id_missing`),
      downstreamDatasetId: scoped(`${blockerPrefix}_downstream_dataset_id_missing`),
      downstreamProjectId: scoped(`${blockerPrefix}_downstream_project_id_invalid`),
      downstreamResourceId: scoped(`${blockerPrefix}_downstream_resource_id_invalid`),
      downstreamResourceType: scoped(`${blockerPrefix}_downstream_resource_type_invalid`),
      downstreamObjectTypeId: scoped(`${blockerPrefix}_downstream_object_type_id_invalid`)
    }),
    ...lineageRefDuplicateBlockersFor(
      lineage,
      scoped(`${blockerPrefix}_upstream_duplicate`),
      scoped(`${blockerPrefix}_downstream_duplicate`)
    ),
    ...(datasetHasIdentity(dataset)
      && Array.isArray(lineage.downstream)
      && !lineageIncludesDataset(lineage, dataset)
      ? [scoped(`${blockerPrefix}_downstream_missing`)]
      : []),
    ...(sourceHasIdentity(source)
      && Array.isArray(lineage.upstream)
      && !lineageUpstreamRefs(lineage).some((upstream) => sourceCoversSource(upstream, source))
      ? [scoped(`${blockerPrefix}_upstream_source_missing`)]
      : [])
  ];
}

function lineageTransactionSourceBlockers(
  input: { transaction: PlatformDatasetKernelTransaction; lineage: PlatformDatasetKernelLineageContract }
): string[] {
  if (!lineageUpstreamRefs(input.lineage).length) return [];
  if (!sourceHasIdentity(input.transaction.source)) return [];
  return lineageUpstreamRefs(input.lineage).some((source) => sourceCoversSource(source, input.transaction.source))
    ? []
    : ["lineage_upstream_transaction_source_missing"];
}

function platformDatasetKernelTransactionLineage(
  transaction: PlatformDatasetKernelTransaction
): PlatformDatasetKernelLineageContract {
  const sourceLineage = platformDatasetKernelLineageFromDataset({
    dataset: transaction.dataset,
    upstream: [transaction.source],
    evidence: transaction.lineage?.evidence ?? [`dataset-transaction:${transaction.transactionId}`]
  });
  if (!transaction.lineage) return sourceLineage;
  if (!lineageRefCollectionsReady(transaction.lineage)) return sourceLineage;
  if (lineageUpstreamRefs(transaction.lineage).some((source) => sourceCoversSource(source, transaction.source))) {
    return transaction.lineage;
  }
  return platformDatasetKernelLineageFromKernelMetadata([
    { lineage: transaction.lineage },
    { lineage: sourceLineage }
  ]) ?? transaction.lineage;
}
