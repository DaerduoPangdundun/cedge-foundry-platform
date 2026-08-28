import type {
  PlatformDatasetKernelProvider,
  PlatformDatasetKernelRowEvent,
  PlatformDatasetKernelTransaction
} from "./platform_dataset_kernel_core.js";
import { PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS } from "./platform_dataset_kernel_core.js";
import {
  platformDatasetKernelKnownProviderDomain as knownProvider,
  platformDatasetKernelRowEventOperationBlockers as rowEventOperationBlockers
} from "./platform_dataset_kernel_transaction_domains.js";
import {
  platformDatasetKernelPrimitiveTableBlockers as primitiveTableBlockers,
  platformDatasetKernelRowEventBlockerId as rowEventBlockerId,
  platformDatasetKernelRowEventTransactionIdBlockers as rowEventTransactionIdBlockers,
  platformDatasetKernelVersionBlockers as kernelVersionBlockers
} from "./platform_dataset_kernel_transaction_identity.js";
import { platformDatasetKernelSameDataset as sameDataset } from "./platform_dataset_kernel_transaction_lineage_refs.js";
import {
  platformDatasetKernelDatasetOptionalKeyBlockers as datasetOptionalKeyBlockers,
  platformDatasetKernelDuplicateRowEventBlockers as duplicateRowEventBlockers,
  platformDatasetKernelDuplicateRowIdBlockers as duplicateRowIdBlockers,
  platformDatasetKernelDuplicateSourcePrimaryKeyBlockers as duplicateSourcePrimaryKeyBlockers,
  platformDatasetKernelRowEventDiagnosticsBlockers as rowEventDiagnosticsBlockers,
  platformDatasetKernelRowEventPayloadBlockers as rowEventPayloadBlockers,
  platformDatasetKernelSourceOptionalKeyBlockers as sourceOptionalKeyBlockers,
  type PlatformDatasetKernelRowEventsRelation
} from "./platform_dataset_kernel_transaction_relations.js";
import {
  platformDatasetKernelNonBlankString as nonBlankString,
  platformDatasetKernelOptionalNonBlankStringBlockers as optionalNonBlankStringBlockers,
  platformDatasetKernelOptionalTemporalCursorBlockers as optionalTemporalCursorBlockers,
  platformDatasetKernelTemporalCursorBlockers as temporalCursorBlockers,
  platformDatasetKernelValidTemporalCursor as validTemporalCursor
} from "./platform_dataset_kernel_transaction_values.js";

export function platformDatasetKernelRowEventBlockers(input: {
  provider: PlatformDatasetKernelProvider;
  transaction: PlatformDatasetKernelTransaction;
}, event: PlatformDatasetKernelRowEvent): string[] {
  const eventBlockerId = rowEventBlockerId(event);
  return [
    ...kernelVersionBlockers(event.kernelVersion, `row_event_kernel_version_invalid:${eventBlockerId}`),
    ...primitiveTableBlockers(
      event.tableId,
      PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.row_event,
      `row_event_table_id_invalid:${eventBlockerId}`
    ),
    ...(nonBlankString(event.recordId) ? [] : [`row_event_record_id_missing:${eventBlockerId}`]),
    ...(nonBlankString(event.eventId) ? [] : ["row_event_id_missing"]),
    ...(nonBlankString(event.rowId) ? [] : [`row_event_row_id_missing:${eventBlockerId}`]),
    ...rowEventOperationBlockers(event.operation, eventBlockerId),
    ...(nonBlankString(event.source.provider) ? [] : [`row_event_source_provider_missing:${eventBlockerId}`]),
    ...(knownProvider(input.provider)
      && nonBlankString(event.source.provider)
      && event.source.provider !== input.provider
      ? [`row_event_provider_mismatch:${eventBlockerId}`]
      : []),
    ...(nonBlankString(event.source.sourceSystem) ? [] : [`row_event_source_system_missing:${eventBlockerId}`]),
    ...(nonBlankString(event.source.sourceId) ? [] : [`row_event_source_id_missing:${eventBlockerId}`]),
    ...(nonBlankString(event.source.runId) ? [] : [`row_event_source_run_id_missing:${eventBlockerId}`]),
    ...sourceOptionalKeyBlockers(
      event.source,
      `row_event_source_instance_id_invalid:${eventBlockerId}`,
      `row_event_source_mirror_id_invalid:${eventBlockerId}`
    ),
    ...(nonBlankString(event.sourcePrimaryKey) ? [] : [`row_event_source_primary_key_missing:${eventBlockerId}`]),
    ...(nonBlankString(event.dataset.datasetId) ? [] : [`row_event_dataset_id_missing:${eventBlockerId}`]),
    ...datasetOptionalKeyBlockers(event.dataset, {
      projectId: `row_event_dataset_project_id_invalid:${eventBlockerId}`,
      resourceId: `row_event_dataset_resource_id_invalid:${eventBlockerId}`,
      resourceType: `row_event_dataset_resource_type_invalid:${eventBlockerId}`,
      objectTypeId: `row_event_dataset_object_type_id_invalid:${eventBlockerId}`
    }),
    ...(sameDataset(event.dataset, input.transaction.dataset) ? [] : [`row_event_dataset_mismatch:${eventBlockerId}`]),
    ...rowEventTransactionIdBlockers(input.transaction, event),
    ...(nonBlankString(event.contentDigest) ? [] : [`row_event_content_digest_missing:${eventBlockerId}`]),
    ...rowEventPayloadBlockers(event.payload, eventBlockerId),
    ...optionalNonBlankStringBlockers(event.searchText, `row_event_search_text_invalid:${eventBlockerId}`),
    ...rowEventDiagnosticsBlockers(event.diagnostics, eventBlockerId),
    ...temporalCursorBlockers(
      event.committedAt,
      `row_event_committed_at_missing:${eventBlockerId}`,
      `row_event_committed_at_invalid:${eventBlockerId}`
    ),
    ...optionalTemporalCursorBlockers(
      event.ingestedAt,
      `row_event_ingested_at_invalid:${eventBlockerId}`
    ),
    ...rowEventDeletedAtBlockers(event, eventBlockerId),
    ...(validTemporalCursor(input.transaction.createdAt)
      && validTemporalCursor(event.committedAt)
      && event.committedAt < input.transaction.createdAt
      ? [`row_event_committed_before_transaction:${eventBlockerId}`]
      : []),
    ...(validTemporalCursor(event.committedAt)
      && validTemporalCursor(input.transaction.committedAt)
      && event.committedAt > input.transaction.committedAt
      ? [`row_event_committed_after_transaction:${eventBlockerId}`]
      : [])
  ];
}

export function platformDatasetKernelRowEventsBlockers(
  input: {
    provider: PlatformDatasetKernelProvider;
    transaction: PlatformDatasetKernelTransaction;
    rowEvents: PlatformDatasetKernelRowEvent[];
  },
  relation: PlatformDatasetKernelRowEventsRelation
): string[] {
  return [
    ...(relation.collectionValid ? [] : ["row_events_invalid"]),
    ...relation.entryBlockers,
    ...(relation.relationValid && !input.rowEvents.length && input.transaction.metrics?.rowCount !== 0 ? ["row_events_missing"] : []),
    ...duplicateRowEventBlockers(input.rowEvents),
    ...duplicateRowIdBlockers(input.rowEvents),
    ...duplicateSourcePrimaryKeyBlockers(input.rowEvents),
    ...input.rowEvents.flatMap((event) => platformDatasetKernelRowEventBlockers(input, event))
  ];
}

function rowEventDeletedAtBlockers(event: PlatformDatasetKernelRowEvent, eventBlockerId: string): string[] {
  if (event.operation === "delete" && !nonBlankString(event.deletedAt)) {
    return [`row_event_deleted_at_missing:${eventBlockerId}`];
  }
  return optionalTemporalCursorBlockers(event.deletedAt, `row_event_deleted_at_invalid:${eventBlockerId}`);
}
