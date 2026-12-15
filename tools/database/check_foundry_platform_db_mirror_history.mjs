// Superseded transactions still own row-event proofs. A head-only query cannot
// find broken references in that history. Reuse the same tenant and snapshot.
export async function verifyHistoricalMirrorReplay(client, options, hydrateRows) {
  const { organizationId, spaceId, namespace } = options;
  const args = [organizationId, spaceId, namespace ?? null];
  const filter = `proof.organization_id = $1 and proof.space_id = $2
      and ($3::text is null or proof.namespace = $3)
      and proof.primitive_type = 'platform_storage_kernel.primitive.row_event'
      and proof.payload_source_provider = 'data_connection_mirror'`;
  // Keep the decoded document local to the scan. The count can otherwise
  // decompress the same inline event for every field and every aggregate.
  const source = `platform_dataset_kernel_primitives proof
       cross join lateral (
         select jsonb_extract_path(proof.payload, variadic array[]::text[]) as body
         offset 0
       ) decoded`;
  const historical = `not exists (
       select 1 from platform_dataset_kernel_projection_heads h
       where (h.organization_id, h.space_id, h.namespace, h.provider, h.dataset_id, h.dataset_transaction_id) =
             (proof.organization_id, proof.space_id, proof.namespace, proof.payload_source_provider,
              proof.payload_dataset_id, proof.payload_transaction_id)
         and h.dataset_scope = public.platform_dataset_kernel_dataset_scope(decoded.body -> 'dataset')
     )`;
  const { rows: [totals] } = await client.query(
    `with events as materialized (
       select decoded.body ? 'dataConnectionRowEventReference' as ref, ${historical} as historical,
              case when not (decoded.body ? 'dataConnectionRowEventReference') then
                (jsonb_typeof(decoded.body -> 'payload') = 'object'
                 and nullif(trim(decoded.body ->> 'eventId'), '') is not null
                 and nullif(trim(decoded.body ->> 'rowId'), '') is not null
                 and nullif(trim(decoded.body ->> 'contentDigest'), '') is not null
                 and decoded.body ->> 'operation' in ('upsert', 'delete')
                 and (decoded.body ->> 'operation' <> 'delete' or
                      nullif(trim(decoded.body ->> 'deletedAt'), '') is not null))
              end as inline_ok
       from ${source} where ${filter}
     )
     select count(*)::bigint as total,
            count(*) filter (where historical and ref)::bigint as refs,
            count(*) filter (where historical and not ref)::bigint as inline_events,
            count(*) filter (where not ref and inline_ok is not true)::bigint as invalid_inline
       from events`, args
  );
  const result = {
    allMirrorEvents: Number(totals.total),
    invalidInlineEvents: Number(totals.invalid_inline),
    historicalInlineEvents: Number(totals.inline_events),
    checkedReferences: 0, readableReferences: 0, unresolvedReferences: 0
  };
  const pageSize = 1000;
  let cursor = [null, null];
  while (result.checkedReferences < Number(totals.refs)) {
    const { rows } = await client.query(
      `select proof.namespace, proof.primitive_id, decoded.body as payload
       from ${source}
       where ${filter} and decoded.body ? 'dataConnectionRowEventReference'
         and ${historical}
         and ($4::text is null or (proof.namespace, proof.primitive_id) > ($4, $5::text))
       order by proof.namespace, proof.primitive_id limit $6`,
      [...args, ...cursor, pageSize]
    );
    if (!rows.length) throw new Error("Historical Mirror replay ended before every reference was checked.");
    const hydrated = await hydrateRows(rows, { organizationId, spaceId, namespace });
    if (hydrated.length > rows.length) throw new Error("Historical Mirror replay returned excess records.");
    result.checkedReferences += rows.length;
    result.readableReferences += hydrated.length;
    result.unresolvedReferences += rows.length - hydrated.length;
    const last = rows.at(-1);
    cursor = [last.namespace, last.primitive_id];
  }
  if (result.checkedReferences !== Number(totals.refs)) throw new Error("Historical Mirror proof count changed.");
  return result;
}
