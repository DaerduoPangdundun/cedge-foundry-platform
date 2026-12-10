-- Initial module for a separate, fresh public edition PostgreSQL database.
create table if not exists public.platform_schema_baseline (
  version text primary key,
  filename text not null,
  checksum text not null,
  status text not null default 'applied',
  started_at timestamptz not null default now(),
  applied_at timestamptz,
  completed_at timestamptz,
  error text
);

do $public_edition$
begin
  if exists (
    select 1 from public.platform_schema_baseline
    where version <> '00_public_edition_bootstrap_v1'
  ) or exists (
    select 1 from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relname ~ '^platform_'
      and c.relname not in ('platform_schema_baseline', 'platform_schema_baseline_pkey')
  ) then
    raise exception 'The public edition requires a separate PostgreSQL database with no existing platform schema';
  end if;
end;
$public_edition$;

create extension if not exists pg_trgm;
