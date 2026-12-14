export function mirrorGenerationRowPayloadJoinSql(rowAlias: string, payloadAlias: string): string {
  // The full key is unique. Keep this as a correlated lookup even when
  // stale statistics would make PostgreSQL flatten the join and repeatedly
  // scan every event in the generation for each base row.
  return `left join lateral (
           select event.event_payload -> 'payload' as payload
             from platform_data_connection_mirror_generation_events event
            where event.organization_id = ${rowAlias}.organization_id and event.space_id = ${rowAlias}.space_id
              and event.namespace = ${rowAlias}.namespace and event.mirror_id = ${rowAlias}.mirror_id
              and event.generation_id = ${rowAlias}.generation_id and event.event_id = ${rowAlias}.payload_event_id
              and event.row_id = ${rowAlias}.row_id and event.row_payload_canonical
            limit 1
         ) ${payloadAlias} on true`;
}

export function mirrorGenerationRowClassificationSql(incomingPayload = "incoming.row_payload"): string {
  return `case when base.row_id is null then 'inserted'
  when row(base.project_id, base.resource_id, base.resource_type,
           base.source_id, base.source_instance_id, base.source_primary_key,
           base.target_dataset_id, base.target_object_type_id,
           base.content_digest, base.schema_digest, base.security, coalesce(base.row_payload, base_payload.payload))
    is distinct from
       row(incoming.project_id, incoming.resource_id, incoming.resource_type,
           incoming.source_id, incoming.source_instance_id, incoming.source_primary_key,
           incoming.target_dataset_id, incoming.target_object_type_id,
           incoming.content_digest, incoming.schema_digest, incoming.security, ${incomingPayload})
  then 'updated' else 'unchanged' end`;
}

// The exact prior event remains owned by its original generation. Count the
// current observation as a change only when the row or its identity has changed.
// Fetch both unique-key sets once per bounded page. The manifest is locked and
// replay digests have been checked before submitting this statement.
export const STAGE_MIRROR_GENERATION_ROWS_SQL = `with incoming as materialized (
  select rows.*, rows.event_payload -> 'payload' as row_payload
    from jsonb_to_recordset($6::jsonb) as rows(
      event_id text, row_id text, project_id text, resource_id text, resource_type text,
      source_id text, source_instance_id text, source_primary_key text,
      target_dataset_id text, target_object_type_id text, schema_version text,
      schema_digest text, content_digest text, search_text text,
      security jsonb, diagnostics jsonb, provenance jsonb, committed_at timestamptz,
      row_digest text, event_digest text, event_payload jsonb
    )
),
base_page as materialized (
  select * from platform_data_connection_mirror_generation_rows
   where organization_id = $1 and space_id = $2 and namespace = $3
     and mirror_id = $4 and generation_id = $8 and row_id = any(array(select row_id from incoming))
),
base_payloads as materialized (
  select row_id, event_id, event_payload -> 'payload' as payload
    from platform_data_connection_mirror_generation_events
   where organization_id = $1 and space_id = $2 and namespace = $3
     and mirror_id = $4 and generation_id = $8 and row_payload_canonical
     and event_id = any(array(select payload_event_id from base_page where payload_event_id is not null))
),
classified as materialized (
  select incoming.*, base.first_seen_at, base.latest_event_id as previous_event_id,
         ${mirrorGenerationRowClassificationSql()} as classification
    from incoming
    left join base_page base on base.row_id = incoming.row_id
    left join base_payloads base_payload
      on base_payload.row_id = base.row_id and base_payload.event_id = base.payload_event_id
),
resolved as materialized (
  select classified.*,
         case when classified.classification = 'unchanged' and exists (
           select 1
             from platform_data_connection_mirror_generation_events prior
             join platform_data_connection_mirror_generations origin
               using (organization_id, space_id, namespace, mirror_id, generation_id)
            where prior.organization_id = $1 and prior.space_id = $2 and prior.namespace = $3
              and prior.mirror_id = $4 and prior.event_id = classified.previous_event_id
              and origin.status in ('published', 'retired')
              and (origin.generation_id = $8 or origin.status = 'retired')
              and prior.row_id = classified.row_id and prior.operation = 'upsert' and prior.deleted_at is null
              and row(prior.project_id, prior.resource_id, prior.resource_type,
                      prior.source_id, prior.source_instance_id, prior.source_primary_key,
                      prior.target_dataset_id, prior.target_object_type_id,
                      prior.content_digest, prior.schema_digest,
                      nullif(prior.event_payload -> 'security', 'null'::jsonb), prior.event_payload -> 'payload')
                is not distinct from
                  row(classified.project_id, classified.resource_id, classified.resource_type,
                      classified.source_id, classified.source_instance_id, classified.source_primary_key,
                      classified.target_dataset_id, classified.target_object_type_id,
                      classified.content_digest, classified.schema_digest, classified.security, classified.row_payload)
         ) then classified.previous_event_id end as inherited_event_id
    from classified
),
inserted as (
  insert into platform_data_connection_mirror_generation_rows
    (organization_id, space_id, namespace, mirror_id, generation_id, row_id,
     project_id, resource_id, resource_type, source_id, source_instance_id,
     source_primary_key, target_dataset_id, target_object_type_id, schema_version,
     schema_digest, content_digest, row_payload, search_text, security, provenance,
     latest_event_id, last_run_id, first_seen_at, updated_at, diagnostics, row_digest, payload_event_id)
  select $1, $2, $3, $4, $5, row_id, project_id, resource_id, resource_type, source_id,
         source_instance_id, source_primary_key, target_dataset_id, target_object_type_id,
         schema_version, schema_digest, content_digest,
         case when sharing.payload_event_id is null then row_payload end, search_text, security,
         case when provenance::text collate pg_catalog."C" = generation.row_provenance_default::text collate pg_catalog."C"
           then null else provenance end,
         coalesce(inherited_event_id, event_id), $7,
         coalesce(first_seen_at, committed_at), committed_at, diagnostics, row_digest, sharing.payload_event_id
    from resolved
    cross join lateral (
      select case when inherited_event_id is null and jsonb_typeof(row_payload) = 'object'
                  then event_id end as payload_event_id
    ) sharing
    cross join (
      select row_provenance_default from platform_data_connection_mirror_generations
       where organization_id = $1 and space_id = $2 and namespace = $3
         and mirror_id = $4 and generation_id = $5
    ) generation
  on conflict (organization_id, space_id, namespace, mirror_id, generation_id, row_id) do nothing
  returning row_id, payload_event_id
),
staged_events as (
  insert into platform_data_connection_mirror_generation_events
    (organization_id, space_id, namespace, mirror_id, generation_id, event_id,
     row_id, run_id, project_id, resource_id, resource_type, source_id,
     source_instance_id, source_primary_key, operation, target_dataset_id,
     target_object_type_id, schema_digest, content_digest, event_digest, event_payload,
     committed_at, ingested_at, deleted_at, row_payload_canonical)
  select $1, $2, $3, $4, $5, event_id, row_id, $7, project_id,
         resource_id, resource_type, source_id, source_instance_id,
         source_primary_key, 'upsert', target_dataset_id,
         target_object_type_id, schema_digest, content_digest, event_digest, event_payload,
         committed_at, committed_at, null, inserted.payload_event_id is not null
    from resolved join inserted using (row_id)
   where inherited_event_id is null
  returning event_id
)
select resolved.event_payload, resolved.classification, staged_events.event_id is not null as published
  from resolved join inserted using (row_id)
  left join staged_events on staged_events.event_id = resolved.event_id
 order by resolved.row_id`;

// The staging manifest lock serializes pages and their retries. Accept identical
// events using their stored digest so an already accepted page needs no journal writes.
export const STAGE_MIRROR_GENERATION_DELETES_SQL = `with matched as materialized (
  select events.*, previous.event_digest as previous_digest
    from jsonb_to_recordset($6::jsonb) as events(
      event_id text, row_id text, run_id text, project_id text, resource_id text,
      resource_type text, source_id text, source_instance_id text,
      source_primary_key text, target_dataset_id text, target_object_type_id text,
      schema_digest text, content_digest text, event_digest text, event_payload jsonb,
      committed_at timestamptz, ingested_at timestamptz, deleted_at timestamptz
    )
    left join platform_data_connection_mirror_generation_events previous
      on previous.organization_id = $1 and previous.space_id = $2 and previous.namespace = $3
     and previous.mirror_id = $4 and previous.generation_id = $5 and previous.event_id = events.event_id
),
inserted as (
  insert into platform_data_connection_mirror_generation_events
    (organization_id, space_id, namespace, mirror_id, generation_id, event_id,
     row_id, run_id, project_id, resource_id, resource_type, source_id,
     source_instance_id, source_primary_key, operation, target_dataset_id,
     target_object_type_id, schema_digest, content_digest, event_digest, event_payload,
     committed_at, ingested_at, deleted_at)
  select $1, $2, $3, $4, $5, event_id, row_id, run_id, project_id, resource_id, resource_type,
         source_id, source_instance_id, source_primary_key, 'delete', target_dataset_id,
         target_object_type_id, schema_digest, content_digest, event_digest, event_payload,
         committed_at, ingested_at, deleted_at
    from matched
   where previous_digest is null
     and not exists (select 1 from matched where previous_digest <> event_digest)
  on conflict (organization_id, space_id, namespace, mirror_id, generation_id, event_id) do nothing
  returning event_id
)
select event_id from matched where previous_digest = event_digest
union all
select event_id from inserted`;

