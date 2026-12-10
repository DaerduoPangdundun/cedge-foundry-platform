-- The latest pointer and the asset graph summary are written together.
do $retire_duplicate_asset_graph_latest$
declare
  legacy_table oid;
  dependent_object text;
  restore_summary_force_rls boolean;
  restore_snapshot_force_rls boolean;
  previous_row_security text := pg_catalog.current_setting('row_security');
begin
  -- Use a fresh snapshot after waiting for concurrent writers.
  if pg_catalog.current_setting('transaction_isolation') not in ('read committed', 'read uncommitted') then
    raise exception 'Retiring public.platform_asset_graph_latest requires a fresh snapshot after locking'
      using errcode = '55000';
  end if;

  -- Match the snapshot writer's lock order.
  lock table only public.platform_asset_graph_snapshots in access exclusive mode;
  lock table only public.platform_asset_graph_latest, only public.platform_asset_graph_summary in access exclusive mode;

  legacy_table := 'public.platform_asset_graph_latest'::regclass;
  restore_summary_force_rls := pg_catalog.row_security_active('public.platform_asset_graph_summary'::regclass);
  if restore_summary_force_rls then
    alter table public.platform_asset_graph_summary no force row level security;
  end if;
  if pg_catalog.row_security_active(legacy_table) then
    alter table public.platform_asset_graph_latest no force row level security;
  end if;
  -- Foreign-key validation also reads the snapshot table.
  restore_snapshot_force_rls := pg_catalog.row_security_active('public.platform_asset_graph_snapshots'::regclass);
  if restore_snapshot_force_rls then
    alter table public.platform_asset_graph_snapshots no force row level security;
  end if;
  perform pg_catalog.set_config('row_security', 'off', true);

  if exists (
    select 1
    from only public.platform_asset_graph_latest latest
    full join only public.platform_asset_graph_summary summary using (organization_id, space_id, namespace)
    where latest.namespace is null or summary.namespace is null
      or (latest.snapshot_id, latest.runtime_id, latest.updated_at) is distinct from
         (summary.latest_snapshot_id, summary.runtime_id, summary.latest_persisted_at)
  ) then
    raise exception 'Cannot retire public.platform_asset_graph_latest because its pointers differ from public.platform_asset_graph_summary'
      using errcode = '55000';
  end if;

  -- Protect dependencies that DROP RESTRICT cannot detect or removes implicitly.
  select dependency.description into dependent_object
  from (
    select pg_catalog.format('routine %s', routine.oid::regprocedure) as description
    from pg_catalog.pg_proc routine
    where routine.prosrc ~* $relation_name$\mplatform_asset_graph_latest\M$relation_name$
    union all
    select pg_catalog.format('publication %I', publication.pubname)
    from pg_catalog.pg_publication_tables publication
    where publication.schemaname = 'public' and publication.tablename = 'platform_asset_graph_latest'
    union all
    select pg_catalog.format('trigger %I', trigger_entry.tgname)
    from pg_catalog.pg_trigger trigger_entry
    where trigger_entry.tgrelid = legacy_table and not trigger_entry.tgisinternal
    union all
    select pg_catalog.format('rule %I', rewrite.rulename)
    from pg_catalog.pg_rewrite rewrite
    where rewrite.ev_class = legacy_table
    union all
    select pg_catalog.format('inherited relation %s', inheritance.inhrelid::regclass)
    from pg_catalog.pg_inherits inheritance
    where legacy_table in (inheritance.inhparent, inheritance.inhrelid)
    union all
    select pg_catalog.format('owned sequence %s', sequence_entry.oid::regclass)
    from pg_catalog.pg_depend dependency_entry
    join pg_catalog.pg_class sequence_entry on sequence_entry.oid = dependency_entry.objid
    where dependency_entry.classid = 'pg_catalog.pg_class'::regclass
      and dependency_entry.refclassid = 'pg_catalog.pg_class'::regclass
      and dependency_entry.refobjid = legacy_table
      and dependency_entry.deptype in ('a', 'i') and sequence_entry.relkind = 'S'
  ) dependency
  limit 1;
  if found then
    raise exception 'Cannot retire public.platform_asset_graph_latest because it has a database dependency'
      using errcode = '2BP01', detail = dependent_object;
  end if;

  -- A deleted snapshot clears its pointer while preserving the summary counters.
  alter table public.platform_asset_graph_summary
    alter column latest_snapshot_id drop not null,
    add constraint platform_asset_graph_summary_latest_snapshot_fk
      foreign key (organization_id, space_id, namespace, latest_snapshot_id)
      references public.platform_asset_graph_snapshots (organization_id, space_id, namespace, snapshot_id)
      on delete set null (latest_snapshot_id);

  drop table public.platform_asset_graph_latest restrict;
  if restore_summary_force_rls then
    alter table public.platform_asset_graph_summary force row level security;
  end if;
  if restore_snapshot_force_rls then
    alter table public.platform_asset_graph_snapshots force row level security;
  end if;
  perform pg_catalog.set_config('row_security', previous_row_security, true);
end;
$retire_duplicate_asset_graph_latest$;
