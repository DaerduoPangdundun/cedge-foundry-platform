-- Project publication needs exact physical counts after switching active locators.
-- New namespaces may have thousands of rows before PostgreSQL first analyzes
-- them. Group the keyed row sets so stale estimates cannot trigger repeated scans.
create or replace function public.platform_object_index_publication_totals(
  target_organization_id text,
  target_space_id text,
  target_namespace text
)
returns table (total_objects integer, total_links integer, object_types jsonb)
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
    raise exception 'Object Index publication totals require tenant-scoped maintenance access'
      using errcode = '42501';
  end if;

  return query
  with active_objects as materialized (
    select active.snapshot_id, active.object_key, active.object_type_id
    from public.platform_active_indexed_objects active
    where active.organization_id = target_organization_id and active.space_id = target_space_id
      and active.namespace = target_namespace
  ), active_links as materialized (
    select active.snapshot_id, active.link_key
    from public.platform_active_object_links active
    where active.organization_id = target_organization_id and active.space_id = target_space_id
      and active.namespace = target_namespace
  ), object_rows as (
    select snapshot_id, object_key, object_type_id from active_objects
    union all
    select physical.snapshot_id, physical.object_key, null::text
    from public.platform_indexed_objects physical
    where physical.organization_id = target_organization_id and physical.space_id = target_space_id
      and physical.namespace = target_namespace
      and physical.snapshot_id = any(array(select distinct snapshot_id from active_objects))
  ), verified_objects as (
    -- Each side has a unique physical key. Only the locator supplies the type.
    select max(object_type_id) as object_type_id
    from object_rows
    group by snapshot_id, object_key
    having count(*) = 2
  ), type_counts as (
    select object_type_id, count(*) as object_count
    from verified_objects
    group by object_type_id
  ), verified_links as (
    select snapshot_id, link_key from active_links
    intersect
    select physical.snapshot_id, physical.link_key
    from public.platform_object_links physical
    where physical.organization_id = target_organization_id and physical.space_id = target_space_id
      and physical.namespace = target_namespace
      and physical.snapshot_id = any(array(select distinct snapshot_id from active_links))
  )
  select coalesce(sum(type_counts.object_count), 0)::integer,
    (select count(*)::integer from verified_links),
    coalesce(jsonb_object_agg(type_counts.object_type_id, type_counts.object_count), '{}'::jsonb)
  from type_counts;
end;
$$;

revoke all on function public.platform_object_index_publication_totals(text, text, text) from public;
grant execute on function public.platform_object_index_publication_totals(text, text, text) to foundry_platform_app;
