// Health checks and retention must agree on the full scoped identity of a journal event.
export const mirrorJournalProofMatchSql = `
  (proof.organization_id, proof.space_id,
   coalesce(proof.payload #>> '{dataConnectionRowEventReference,namespace}', proof.namespace),
   proof.payload #>> '{source,mirrorId}',
   proof.payload #>> '{dataConnectionRowEventReference,eventId}') =
  (source_event.organization_id, source_event.space_id, source_event.namespace,
   source_event.mirror_id, source_event.event_id)
  and proof.primitive_type = 'platform_storage_kernel.primitive.row_event'
  and proof.payload_source_provider = 'data_connection_mirror'
  and proof.payload #>> '{dataConnectionRowEventReference,kind}' = 'platform_dataset_kernel_data_connection_row_event_reference'
  and (proof.payload ->> 'eventId', proof.payload ->> 'rowId', proof.payload ->> 'operation',
       proof.payload ->> 'contentDigest', proof.payload #>> '{source,sourceId}') =
      (source_event.event_id, source_event.row_id, source_event.operation,
       source_event.content_digest, source_event.source_id)`;
