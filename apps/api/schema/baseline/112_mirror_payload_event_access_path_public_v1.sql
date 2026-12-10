-- Support referential checks when a producing Mirror event is changed or removed.
create index if not exists platform_dc_mirror_rows_payload_event_fk_idx
  on public.platform_data_connection_mirror_generation_rows
  (organization_id, space_id, namespace, mirror_id, generation_id, payload_event_id);

-- An environment may already have the concurrently built repair index.
do $check_mirror_payload_event_access_path$
begin
  if not exists (
    select 1
    from pg_catalog.pg_index idx
    join pg_catalog.pg_class relation on relation.oid = idx.indexrelid
    join pg_catalog.pg_am method on method.oid = relation.relam
    where idx.indexrelid = 'public.platform_dc_mirror_rows_payload_event_fk_idx'::regclass
      and idx.indrelid = 'public.platform_data_connection_mirror_generation_rows'::regclass
      and idx.indisvalid and idx.indisready and idx.indislive
      and not idx.indisunique
      and idx.indnatts = 6 and idx.indnkeyatts = 6
      and idx.indpred is null and idx.indexprs is null and method.amname = 'btree'
      and array(
        select pg_catalog.pg_get_indexdef(idx.indexrelid, position, true)
        from pg_catalog.generate_series(1, 6) position
        order by position
      ) = array['organization_id', 'space_id', 'namespace', 'mirror_id', 'generation_id', 'payload_event_id']
  ) then
    raise exception 'Existing Mirror payload-event index does not match the required access path'
      using errcode = '55000';
  end if;
end;
$check_mirror_payload_event_access_path$;
