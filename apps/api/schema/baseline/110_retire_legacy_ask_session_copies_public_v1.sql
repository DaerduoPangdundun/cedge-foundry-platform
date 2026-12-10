-- The assistant now records completion metadata in platform_events.
do $retire_legacy_ask_session_copies$
declare
  previous_row_security text := current_setting('row_security');
begin
  if current_setting('transaction_isolation') not in ('read committed', 'read uncommitted') then
    raise exception 'Retiring legacy ask session copies requires a fresh snapshot after locking'
      using errcode = '55000';
  end if;

  lock table only public.platform_agent_sessions in access exclusive mode;
  if pg_catalog.row_security_active('public.platform_agent_sessions'::regclass) then
    alter table public.platform_agent_sessions no force row level security;
  end if;
  perform set_config('row_security', 'off', true);

  if exists (select 1 from only public.platform_agent_sessions) then
    raise exception 'Cannot retire public.platform_agent_sessions because it contains historical records'
      using errcode = '55000';
  end if;
  if exists (select 1 from pg_catalog.pg_proc routine where routine.prosrc ~* '\mplatform_agent_sessions\M')
    or exists (select 1 from pg_catalog.pg_publication_tables publication
      where publication.schemaname = 'public' and publication.tablename = 'platform_agent_sessions')
    or exists (select 1 from pg_catalog.pg_trigger trigger_definition
      where trigger_definition.tgrelid = 'public.platform_agent_sessions'::regclass and not trigger_definition.tgisinternal)
  then
    raise exception 'Cannot retire public.platform_agent_sessions because it has a routine, publication, or trigger dependency'
      using errcode = '2BP01';
  end if;

  drop table public.platform_agent_sessions restrict;
  perform set_config('row_security', previous_row_security, true);
end;
$retire_legacy_ask_session_copies$;
