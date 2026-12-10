-- A row may share the payload of its producing upsert in the same generation.
-- The schema runner holds the locks and installs the new guards in one transaction.
do $backfill_mirror_row_payload$
declare
  previous_row_security text := current_setting('row_security');
  matched_count bigint;
  marked_count bigint;
  moved_count bigint;
begin
  lock table public.platform_data_connection_mirror_generations,
    public.platform_data_connection_mirror_generation_rows,
    public.platform_data_connection_mirror_generation_events in access exclusive mode;

  -- Permit the schema owner to rewrite sealed rows across tenants under the locks.
  alter table public.platform_data_connection_mirror_generation_events
    add column row_payload_canonical boolean not null default false,
    no force row level security,
    disable trigger platform_dc_mirror_generation_events_staging_guard;

  alter table public.platform_data_connection_mirror_generation_rows
    add column payload_event_id text,
    alter column row_payload drop not null,
    no force row level security,
    disable trigger platform_dc_mirror_generation_rows_staging_guard;

  perform set_config('row_security', 'off', true);

  -- JSONB equality ignores numeric scale. Compare its canonical text bytewise.
  create temporary table dc_mirror_row_payload_backfill on commit drop as
    select mirror_row.organization_id, mirror_row.space_id, mirror_row.namespace,
      mirror_row.mirror_id, mirror_row.generation_id, mirror_row.row_id, producer.event_id,
      mirror_row.row_digest, mirror_row.content_digest,
      mirror_row.row_payload::text collate pg_catalog."C" as payload_text
    from public.platform_data_connection_mirror_generation_rows mirror_row
    join public.platform_data_connection_mirror_generation_events producer
      on (producer.organization_id, producer.space_id, producer.namespace,
          producer.mirror_id, producer.generation_id, producer.event_id) =
         (mirror_row.organization_id, mirror_row.space_id, mirror_row.namespace,
          mirror_row.mirror_id, mirror_row.generation_id, mirror_row.latest_event_id)
     and producer.row_id = mirror_row.row_id
     and producer.event_digest = mirror_row.row_digest
     and producer.content_digest = mirror_row.content_digest
    where producer.operation = 'upsert'
      and producer.deleted_at is null
      and jsonb_typeof(producer.event_payload -> 'payload') = 'object'
      and (producer.event_payload -> 'payload')::text collate pg_catalog."C" =
          mirror_row.row_payload::text collate pg_catalog."C";
  get diagnostics matched_count = row_count;
  analyze pg_temp.dc_mirror_row_payload_backfill;

  update public.platform_data_connection_mirror_generation_events producer
  set row_payload_canonical = true
  from pg_temp.dc_mirror_row_payload_backfill matched
  where (producer.organization_id, producer.space_id, producer.namespace,
         producer.mirror_id, producer.generation_id, producer.event_id) =
        (matched.organization_id, matched.space_id, matched.namespace,
         matched.mirror_id, matched.generation_id, matched.event_id);
  get diagnostics marked_count = row_count;

  update public.platform_data_connection_mirror_generation_rows mirror_row
  set row_payload = null, payload_event_id = matched.event_id
  from pg_temp.dc_mirror_row_payload_backfill matched
  where (mirror_row.organization_id, mirror_row.space_id, mirror_row.namespace,
         mirror_row.mirror_id, mirror_row.generation_id, mirror_row.row_id) =
        (matched.organization_id, matched.space_id, matched.namespace,
         matched.mirror_id, matched.generation_id, matched.row_id);
  get diagnostics moved_count = row_count;

  if marked_count <> matched_count or moved_count <> matched_count then
    raise exception 'Mirror payload backfill matched % rows, marked % events, and moved % payloads',
      matched_count, marked_count, moved_count;
  end if;

  if exists (
    select 1
    from pg_temp.dc_mirror_row_payload_backfill matched
    left join public.platform_data_connection_mirror_generation_rows mirror_row
      using (organization_id, space_id, namespace, mirror_id, generation_id, row_id)
    left join public.platform_data_connection_mirror_generation_events producer
      using (organization_id, space_id, namespace, mirror_id, generation_id, event_id)
    where mirror_row.row_payload is not null
       or mirror_row.payload_event_id is distinct from matched.event_id
       or mirror_row.latest_event_id is distinct from matched.event_id
       or mirror_row.row_digest is distinct from matched.row_digest
       or mirror_row.content_digest is distinct from matched.content_digest
       or producer.row_payload_canonical is distinct from true
       or producer.row_id is distinct from matched.row_id
       or producer.event_digest is distinct from matched.row_digest
       or producer.content_digest is distinct from matched.content_digest
       or (producer.event_payload -> 'payload')::text collate pg_catalog."C"
          is distinct from matched.payload_text
  ) then
    raise exception 'Mirror payload backfill did not preserve each row and its exact producing event';
  end if;

  alter table public.platform_data_connection_mirror_generation_rows
    force row level security,
    enable trigger platform_dc_mirror_generation_rows_staging_guard;

  alter table public.platform_data_connection_mirror_generation_events
    force row level security,
    enable trigger platform_dc_mirror_generation_events_staging_guard;

  perform set_config('row_security', previous_row_security, true);
end;
$backfill_mirror_row_payload$;

alter table public.platform_data_connection_mirror_generation_events
  add constraint platform_dc_mirror_events_canonical_payload_chk check (
    not row_payload_canonical or (
      operation = 'upsert' and deleted_at is null
      and (jsonb_typeof(event_payload -> 'payload') = 'object') is true
    )
  );

alter table public.platform_data_connection_mirror_generation_rows
  add constraint platform_dc_mirror_rows_payload_storage_chk check (
    (row_payload is not null and payload_event_id is null)
    or (row_payload is null and payload_event_id is not null and payload_event_id = latest_event_id)
  ),
  add constraint platform_dc_mirror_rows_payload_event_fk
    foreign key (organization_id, space_id, namespace, mirror_id, generation_id, payload_event_id)
    references public.platform_data_connection_mirror_generation_events
      (organization_id, space_id, namespace, mirror_id, generation_id, event_id)
    deferrable initially deferred;

-- Reverse FK checks during generation deletion can find shared rows by event ID.
create index platform_dc_mirror_rows_payload_event_idx
  on public.platform_data_connection_mirror_generation_rows (payload_event_id)
  where payload_event_id is not null;

create function public.platform_assert_dc_mirror_row_payload_event()
returns trigger
language plpgsql
security invoker
set search_path = pg_catalog
as $$
declare
  previous_organization_id text := current_setting('foundry.organization_id', true);
  previous_space_id text := current_setting('foundry.space_id', true);
begin
  -- The caller may have changed tenant context before deferred checks fire.
  perform set_config('foundry.organization_id', new.organization_id, true);
  perform set_config('foundry.space_id', new.space_id, true);

  -- Read the current row so fixes, replacements and deletes in the same
  -- transaction do not leave a stale trigger image to validate.
  if exists (
    select 1
    from public.platform_data_connection_mirror_generation_rows mirror_row
    where (mirror_row.organization_id, mirror_row.space_id, mirror_row.namespace,
           mirror_row.mirror_id, mirror_row.generation_id, mirror_row.row_id) =
          (new.organization_id, new.space_id, new.namespace, new.mirror_id, new.generation_id, new.row_id)
      and mirror_row.payload_event_id is not null
      and not exists (
        select 1
        from public.platform_data_connection_mirror_generation_events producer
        where (producer.organization_id, producer.space_id, producer.namespace,
               producer.mirror_id, producer.generation_id, producer.event_id) =
              (mirror_row.organization_id, mirror_row.space_id, mirror_row.namespace,
               mirror_row.mirror_id, mirror_row.generation_id, mirror_row.payload_event_id)
          and producer.row_payload_canonical
          and producer.row_id = mirror_row.row_id
          and producer.event_digest = mirror_row.row_digest
          and producer.content_digest = mirror_row.content_digest
      )
  ) then
    raise exception using errcode = '23514', constraint = tg_name,
      message = format('mirror row %s does not reference its producing upsert in generation %s',
        new.row_id, new.generation_id);
  end if;

  perform set_config('foundry.organization_id', coalesce(previous_organization_id, ''), true);
  perform set_config('foundry.space_id', coalesce(previous_space_id, ''), true);
  return null;
end;
$$;

create constraint trigger platform_dc_mirror_rows_payload_event_proof
after insert or update on public.platform_data_connection_mirror_generation_rows
deferrable initially deferred
for each row when (new.payload_event_id is not null)
execute function public.platform_assert_dc_mirror_row_payload_event();

create function public.platform_guard_dc_mirror_canonical_payload_event()
returns trigger
language plpgsql
security invoker
set search_path = pg_catalog
as $$
begin
  if tg_op = 'UPDATE' then
    if old.row_payload_canonical is distinct from new.row_payload_canonical
       or (old.row_payload_canonical and
           to_jsonb(old)::text collate pg_catalog."C" is distinct from
           to_jsonb(new)::text collate pg_catalog."C") then
      raise exception using errcode = '55000',
        message = format('mirror event %s cannot change its canonical payload record', old.event_id);
    end if;
    return new;
  end if;

  -- Parent-driven retention cascades run once the owning generation is absent.
  if old.row_payload_canonical and exists (
    select 1
    from public.platform_data_connection_mirror_generations generation
    where (generation.organization_id, generation.space_id, generation.namespace,
           generation.mirror_id, generation.generation_id) =
          (old.organization_id, old.space_id, old.namespace, old.mirror_id, old.generation_id)
    for share
  ) then
    raise exception using errcode = '55000',
      message = format('mirror event %s is owned by generation %s', old.event_id, old.generation_id);
  end if;
  return old;
end;
$$;

create trigger platform_dc_mirror_row_payload_event_guard
before update or delete on public.platform_data_connection_mirror_generation_events
for each row execute function public.platform_guard_dc_mirror_canonical_payload_event();
