-- Effective row provenance is the inline value, or the default from its scoped generation.
-- The schema runner holds this module in one transaction, including guard installation.
do $backfill_mirror_row_provenance$
declare
  previous_row_security text := current_setting('row_security');
begin
  lock table public.platform_data_connection_mirror_generations,
    public.platform_data_connection_mirror_generation_rows in access exclusive mode;

  -- Temporarily allow the schema owner to rewrite the representation of sealed rows
  -- across tenants while both tables are exclusively locked.
  alter table public.platform_data_connection_mirror_generations
    add column row_provenance_default jsonb,
    add constraint platform_dc_mirror_generations_provenance_default_chk
      check (row_provenance_default is null or jsonb_typeof(row_provenance_default) = 'object'),
    no force row level security,
    disable trigger platform_dc_mirror_generations_transition_guard;

  alter table public.platform_data_connection_mirror_generation_rows
    alter column provenance drop not null,
    no force row level security,
    disable trigger platform_dc_mirror_generation_rows_staging_guard;

  perform set_config('row_security', 'off', true);

  -- Canonical text distinguishes JSONB objects whose numeric scales compare equal.
  -- Bytewise ordering also makes equal-frequency ties independent of locale.
  create temporary table dc_mirror_provenance_backfill on commit drop as
    select distinct on (organization_id, space_id, namespace, mirror_id, generation_id)
      organization_id, space_id, namespace, mirror_id, generation_id, provenance_text, duplicate_count
    from (
      select organization_id, space_id, namespace, mirror_id, generation_id,
        provenance::text collate pg_catalog."C" as provenance_text, count(*) as duplicate_count
      from public.platform_data_connection_mirror_generation_rows
      where jsonb_typeof(provenance) = 'object'
      group by organization_id, space_id, namespace, mirror_id, generation_id,
        provenance::text collate pg_catalog."C"
      having count(*) > 1
    ) duplicates
    order by organization_id, space_id, namespace, mirror_id, generation_id,
      duplicate_count desc, provenance_text;

  update public.platform_data_connection_mirror_generations generation
  set row_provenance_default = chosen.provenance_text::jsonb
  from pg_temp.dc_mirror_provenance_backfill chosen
  where (generation.organization_id, generation.space_id, generation.namespace,
         generation.mirror_id, generation.generation_id) =
        (chosen.organization_id, chosen.space_id, chosen.namespace, chosen.mirror_id, chosen.generation_id);

  update public.platform_data_connection_mirror_generation_rows mirror_row
  set provenance = null
  from pg_temp.dc_mirror_provenance_backfill chosen
  where (mirror_row.organization_id, mirror_row.space_id, mirror_row.namespace,
         mirror_row.mirror_id, mirror_row.generation_id) =
        (chosen.organization_id, chosen.space_id, chosen.namespace, chosen.mirror_id, chosen.generation_id)
    and mirror_row.provenance::text collate pg_catalog."C" = chosen.provenance_text;

  if exists (
    select 1
    from pg_temp.dc_mirror_provenance_backfill chosen
    left join public.platform_data_connection_mirror_generations generation
      using (organization_id, space_id, namespace, mirror_id, generation_id)
    where generation.row_provenance_default::text collate pg_catalog."C"
      is distinct from chosen.provenance_text
  ) then
    raise exception 'Mirror provenance backfill did not preserve the selected generation defaults';
  end if;

  if exists (
    select 1
    from pg_temp.dc_mirror_provenance_backfill chosen
    cross join lateral (
      select count(*) filter (where mirror_row.provenance is null) as inherited_count,
        count(*) filter (
          where mirror_row.provenance::text collate pg_catalog."C" = chosen.provenance_text
        ) as remaining_matches
      from public.platform_data_connection_mirror_generation_rows mirror_row
      where (mirror_row.organization_id, mirror_row.space_id, mirror_row.namespace,
             mirror_row.mirror_id, mirror_row.generation_id) =
            (chosen.organization_id, chosen.space_id, chosen.namespace, chosen.mirror_id, chosen.generation_id)
    ) verified
    where verified.inherited_count <> chosen.duplicate_count or verified.remaining_matches <> 0
  ) or exists (
    select 1
    from public.platform_data_connection_mirror_generation_rows mirror_row
    where mirror_row.provenance is null and not exists (
      select 1
      from pg_temp.dc_mirror_provenance_backfill chosen
      where (chosen.organization_id, chosen.space_id, chosen.namespace, chosen.mirror_id, chosen.generation_id) =
            (mirror_row.organization_id, mirror_row.space_id, mirror_row.namespace,
             mirror_row.mirror_id, mirror_row.generation_id)
    )
  ) then
    raise exception 'Mirror provenance backfill did not replace exactly the scoped duplicate rows';
  end if;

  alter table public.platform_data_connection_mirror_generation_rows
    force row level security,
    enable trigger platform_dc_mirror_generation_rows_staging_guard;

  alter table public.platform_data_connection_mirror_generations
    force row level security,
    enable trigger platform_dc_mirror_generations_transition_guard;

  perform set_config('row_security', previous_row_security, true);
end;
$backfill_mirror_row_provenance$;

create or replace function public.platform_assert_data_connection_mirror_generation_child_staging()
returns trigger
language plpgsql
security invoker
set search_path = pg_catalog
as $$
declare
  parent_status text;
  parent_has_default boolean;
begin
  if tg_op in ('UPDATE', 'DELETE') then
    execute format(
      'select status from %I.platform_data_connection_mirror_generations
        where organization_id = $1 and space_id = $2 and namespace = $3
          and mirror_id = $4 and generation_id = $5
        for share',
      tg_table_schema
    )
      into parent_status
      using old.organization_id, old.space_id, old.namespace, old.mirror_id, old.generation_id;

    -- A parent-driven ON DELETE CASCADE sees no parent row and must remain
    -- available to retention. A direct child mutation still sees its parent.
    if parent_status is not null and parent_status <> 'staging' then
      raise exception using
        errcode = '55000',
        message = format(
          'mirror generation %s is %s; sealed generation children are immutable',
          old.generation_id,
          parent_status
        );
    end if;
  end if;

  if tg_op in ('INSERT', 'UPDATE') then
    execute format(
      'select status, row_provenance_default is not null from %I.platform_data_connection_mirror_generations
        where organization_id = $1 and space_id = $2 and namespace = $3
          and mirror_id = $4 and generation_id = $5
        for share',
      tg_table_schema
    )
      into parent_status, parent_has_default
      using new.organization_id, new.space_id, new.namespace, new.mirror_id, new.generation_id;

    if parent_status is null then
      raise exception using
        errcode = '23503',
        message = format('mirror generation %s does not exist', new.generation_id);
    end if;
    if parent_status <> 'staging' then
      raise exception using
        errcode = '55000',
        message = format(
          'mirror generation %s is %s; sealed generation children are immutable',
          new.generation_id,
          parent_status
        );
    end if;
    if tg_table_name = 'platform_data_connection_mirror_generation_rows' then
      if new.provenance is null and not parent_has_default then
        raise exception using
          errcode = '23502', column = 'provenance', table = tg_table_name, schema = tg_table_schema,
          message = format('mirror generation %s requires inline provenance until a default is set', new.generation_id);
      end if;
    end if;
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

create function public.platform_assert_dc_mirror_generation_provenance_default()
returns trigger
language plpgsql
security invoker
set search_path = pg_catalog
as $$
begin
  if old.row_provenance_default is not null or old.status <> 'staging'
     or new.status <> 'staging' or old.staged_row_count <> 0 then
    raise exception using errcode = '55000',
      message = format('mirror generation %s can only select a provenance default before staging rows', old.generation_id);
  end if;
  return new;
end;
$$;

create trigger platform_dc_mirror_generations_provenance_default_guard
before update of row_provenance_default on public.platform_data_connection_mirror_generations
for each row
when (old.row_provenance_default::text collate pg_catalog."C"
      is distinct from new.row_provenance_default::text collate pg_catalog."C")
execute function public.platform_assert_dc_mirror_generation_provenance_default();
