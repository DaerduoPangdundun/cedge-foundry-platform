-- Retire the initializer's unused space membership table.
do $retire_legacy_space_memberships$
declare
  target record;
  dependent_object text;
  previous_row_security text := pg_catalog.current_setting('row_security');
begin
  -- A transaction-wide snapshot can miss writes committed while waiting for the lock.
  if pg_catalog.current_setting('transaction_isolation') not in ('read committed', 'read uncommitted') then
    raise exception 'Retiring public.platform_space_memberships requires a fresh snapshot after locking'
      using errcode = '55000';
  end if;

  lock table only public.platform_space_memberships in access exclusive mode;
  select relation.oid, relation.reltype, row_type.typarray into strict target
  from pg_catalog.pg_class relation
  join pg_catalog.pg_type row_type on row_type.oid = relation.reltype
  where relation.oid = 'public.platform_space_memberships'::regclass;

  -- Let the owning migration role see all tenants. A failed drop rolls back the RLS change.
  if pg_catalog.row_security_active(target.oid) then
    alter table public.platform_space_memberships no force row level security;
  end if;
  perform pg_catalog.set_config('row_security', 'off', true);

  -- The initializer supplies these five exact values and lets created_at default to now().
  if exists (
    select 1 from only public.platform_space_memberships membership
    where (pg_catalog.to_jsonb(membership) - 'created_at') is distinct from
      '{"space_id":"platform-default","principal_id":"admin","principal_type":"user","role":"owner","created_by":"system"}'::jsonb
      or pg_catalog.isfinite(membership.created_at) is distinct from true
  ) or exists (select 1 from only public.platform_space_memberships offset 1) then
    raise exception 'Cannot retire public.platform_space_memberships because it contains non-initializer rows'
      using errcode = '55000';
  end if;

  -- Also protect objects that DROP RESTRICT can remove implicitly or cannot see.
  select dependency.description into dependent_object
  from (
    select pg_catalog.pg_describe_object(d.classid, d.objid, d.objsubid) as description
    from pg_catalog.pg_depend d
    left join pg_catalog.pg_constraint constraint_entry
      on d.classid = 'pg_catalog.pg_constraint'::regclass and constraint_entry.oid = d.objid
    left join pg_catalog.pg_policy policy
      on d.classid = 'pg_catalog.pg_policy'::regclass and policy.oid = d.objid
    left join pg_catalog.pg_class dependent_relation
      on d.classid = 'pg_catalog.pg_class'::regclass and dependent_relation.oid = d.objid
    where ((d.refclassid = 'pg_catalog.pg_class'::regclass and d.refobjid = target.oid)
        or (d.refclassid = 'pg_catalog.pg_type'::regclass and d.refobjid in (target.reltype, target.typarray)))
      and (d.deptype = 'n' or (d.deptype in ('a', 'i') and dependent_relation.relkind = 'S'))
      and constraint_entry.conrelid is distinct from target.oid
      and policy.polrelid is distinct from target.oid
    union all
    select pg_catalog.format('inherited relation %s', inheritance.inhrelid::regclass)
    from pg_catalog.pg_inherits inheritance
    where target.oid in (inheritance.inhparent, inheritance.inhrelid)
    union all
    select pg_catalog.format('routine %s', routine.oid::regprocedure)
    from pg_catalog.pg_proc routine
    where routine.prosrc ~* $relation_name$\mplatform_space_memberships\M$relation_name$
    union all
    select pg_catalog.format('publication %I', publication.pubname)
    from pg_catalog.pg_publication_tables publication
    where publication.schemaname = 'public' and publication.tablename = 'platform_space_memberships'
    union all
    select pg_catalog.format('trigger %I', trigger.tgname)
    from pg_catalog.pg_trigger trigger
    where trigger.tgrelid = target.oid and not trigger.tgisinternal
    union all
    select pg_catalog.format('rule %I', rewrite.rulename)
    from pg_catalog.pg_rewrite rewrite
    where rewrite.ev_class = target.oid
  ) dependency
  limit 1;
  if found then
    raise exception 'Cannot retire public.platform_space_memberships because it has a database dependency'
      using errcode = '2BP01', detail = dependent_object;
  end if;

  drop table public.platform_space_memberships restrict;
  perform pg_catalog.set_config('row_security', previous_row_security, true);
end;
$retire_legacy_space_memberships$;
