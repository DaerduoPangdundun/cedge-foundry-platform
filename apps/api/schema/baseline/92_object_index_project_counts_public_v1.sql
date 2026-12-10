-- Project type counts are an internal fast path. Count a locator only if its
-- exact physical row exists, and use the type from that row as the reader does.
create or replace function public.platform_count_indexed_object_types_by_source_prefix(
  target_organization_id text,
  target_space_id text,
  target_namespace text,
  target_data_source_prefix text
)
returns table (object_type_id text, object_count integer)
language plpgsql
stable
security definer
set search_path = pg_catalog, pg_temp
set row_security = off
as $$
begin
  if not public.platform_object_security_is_trusted_maintenance()
    or target_organization_id is distinct from public.platform_current_organization_id()
    or target_space_id is distinct from public.platform_current_space_id()
    or target_namespace is null then
    raise exception 'Object Index project totals require tenant-scoped maintenance access'
      using errcode = '42501';
  end if;

  return query
  with project_keys as materialized (
    select active.snapshot_id, active.object_key
    from public.platform_active_indexed_objects active
    where active.organization_id = target_organization_id and active.space_id = target_space_id
      and active.namespace = target_namespace and active.replacement_scope = target_data_source_prefix
  ), project_rows as (
    select keys.snapshot_id, keys.object_key, null::text as physical_type_id from project_keys keys
    union all
    select physical.snapshot_id, physical.object_key, physical.object_type_id
    from public.platform_indexed_objects physical
    where physical.organization_id = target_organization_id and physical.space_id = target_space_id
      and physical.namespace = target_namespace
      and physical.snapshot_id = any(array(select distinct keys.snapshot_id from project_keys keys))
  ), verified as (
    select max(records.physical_type_id) as type_id
    from project_rows records
    group by records.snapshot_id, records.object_key
    having count(*) = 2
  )
  select verified.type_id, count(*)::integer
  from verified
  group by verified.type_id;
end;
$$;

revoke all on function public.platform_count_indexed_object_types_by_source_prefix(text, text, text, text) from public;
grant execute on function public.platform_count_indexed_object_types_by_source_prefix(text, text, text, text) to foundry_platform_app;
