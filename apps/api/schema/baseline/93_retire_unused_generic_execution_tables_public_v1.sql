-- Retire the unused generic execution tables as one migration.
do $retire_unused_generic_execution_tables$
declare
  target record;
  has_rows boolean;
  dependent_object text;
  previous_row_security text := current_setting('row_security');
begin
  -- A transaction-wide snapshot can miss rows committed while waiting for the locks.
  if current_setting('transaction_isolation') not in ('read committed', 'read uncommitted') then
    raise exception 'Retiring the unused execution tables requires a fresh snapshot after locking'
      using errcode = '55000';
  end if;

  lock table public.platform_execution_idempotency,
    public.platform_execution_leases,
    public.platform_execution_outbox in access exclusive mode;

  perform set_config('row_security', 'off', true);
  for target in
    select c.oid, c.relname, c.reltype, row_type.typarray
    from pg_catalog.pg_class c
    join pg_catalog.pg_type row_type on row_type.oid = c.reltype
    where c.oid in ('public.platform_execution_idempotency'::regclass,
      'public.platform_execution_leases'::regclass,
      'public.platform_execution_outbox'::regclass)
    order by c.relname
  loop
    -- An owning migration role can inspect every tenant while the lock is held.
    -- The table is dropped on success and its original RLS settings survive rollback.
    if pg_catalog.row_security_active(target.oid) then
      execute format('alter table public.%I no force row level security', target.relname);
    end if;
    execute format('select exists (select 1 from public.%I)', target.relname) into has_rows;
    if has_rows then
      raise exception 'Cannot retire public.% because it contains rows', target.relname
        using errcode = '55000';
    end if;

    -- Check incoming dependencies before dropping any target, including dependencies
    -- from another target and text routine bodies that DROP RESTRICT cannot see.
    select dependency.description into dependent_object
    from (
      select pg_catalog.pg_describe_object(d.classid, d.objid, d.objsubid) as description
      from pg_catalog.pg_depend d
      left join pg_catalog.pg_constraint c on d.classid = 'pg_catalog.pg_constraint'::regclass and c.oid = d.objid
      left join pg_catalog.pg_policy p on d.classid = 'pg_catalog.pg_policy'::regclass and p.oid = d.objid
      where d.deptype = 'n'
        and ((d.refclassid = 'pg_catalog.pg_class'::regclass and d.refobjid = target.oid)
          or (d.refclassid = 'pg_catalog.pg_type'::regclass and d.refobjid in (target.reltype, target.typarray)))
        and c.conrelid is distinct from target.oid
        and p.polrelid is distinct from target.oid
      union all
      select format('routine %s', routine.oid::regprocedure)
      from pg_catalog.pg_proc routine
      where routine.prosrc ~* ('\m' || target.relname || '\M')
      union all
      select format('publication %I', publication.pubname)
      from pg_catalog.pg_publication_tables publication
      where publication.schemaname = 'public' and publication.tablename = target.relname
      union all
      select format('trigger %I', trigger.tgname)
      from pg_catalog.pg_trigger trigger
      where trigger.tgrelid = target.oid and not trigger.tgisinternal
    ) dependency
    limit 1;
    if found then
      raise exception 'Cannot retire public.% because it has a database dependency', target.relname
        using errcode = '2BP01', detail = dependent_object;
    end if;
  end loop;

  drop table public.platform_execution_idempotency restrict;
  drop table public.platform_execution_leases restrict;
  drop table public.platform_execution_outbox restrict;
  perform set_config('row_security', previous_row_security, true);
end;
$retire_unused_generic_execution_tables$;
