\set ON_ERROR_STOP on

-- RETIRED MUTATOR: the former one-off reset walked every public table, matched
-- project ids against to_jsonb(row)::text, disabled replication triggers, and
-- deleted FK orphans generically. That can corrupt immutable snapshot stores
-- whose payload happens to mention a project id. Keep this filename only as a
-- read-only migration review for operators who still have the old command.
\if :{?apply}
  \if :apply
    \echo 'This broad two-project reset mutator is retired. Use governed, domain-specific deletion workflows.'
    \quit 3
  \endif
\endif

begin transaction read only;
set local lock_timeout = '5s';
set local statement_timeout = '2min';
set local idle_in_transaction_session_timeout = '5min';

create temporary table reset_keep_projects (
  project_id text primary key,
  expected_name text not null,
  expected_kind text
) on commit drop;

insert into reset_keep_projects(project_id, expected_name, expected_kind) values
  ('platform-system', 'Platform Infrastructure', 'system'),
  ('project-item-5d38fcb6', 'Hong Kong School Operations', 'demo'),
  ('project-singapore-maritime-operations-english-86949451', 'Singapore Maritime Operations', null);

do $validate_keep_projects$
declare
  missing_count integer;
  unexpected_count integer;
begin
  select count(*) into missing_count
  from reset_keep_projects keep
  left join platform_projects projects on projects.project_id = keep.project_id
  where projects.project_id is null;
  if missing_count <> 0 then
    raise exception 'Two-project review is missing % required project rows', missing_count;
  end if;

  select count(*) into unexpected_count
  from reset_keep_projects keep
  join platform_projects projects on projects.project_id = keep.project_id
  where projects.name <> keep.expected_name
     or projects.status <> 'active'
     or (keep.expected_kind is not null and projects.metadata->>'kind' is distinct from keep.expected_kind);
  if unexpected_count <> 0 then
    raise exception 'Two-project review found % retained projects with unexpected identity or state', unexpected_count;
  end if;
end $validate_keep_projects$;

create temporary table reset_candidate_report (
  table_name text primary key,
  candidate_rows bigint not null,
  project_fk_to_platform_projects boolean not null
) on commit drop;

do $review_direct_project_rows$
declare
  relation record;
  candidate_rows bigint;
  has_project_fk boolean;
begin
  for relation in
    select namespace.nspname as schema_name, tables.relname as table_name, tables.oid as table_oid
    from pg_class tables
    join pg_namespace namespace on namespace.oid = tables.relnamespace
    where namespace.nspname = 'public'
      and tables.relkind in ('r', 'p')
      and not tables.relispartition
      and exists (
        select 1 from pg_attribute columns
        where columns.attrelid = tables.oid
          and columns.attname = 'project_id'
          and not columns.attisdropped
      )
    order by tables.relname
  loop
    execute format(
      'select count(*) from %I.%I target where target.project_id is not null '
      || 'and not exists (select 1 from reset_keep_projects keep where keep.project_id = target.project_id)',
      relation.schema_name,
      relation.table_name
    ) into candidate_rows;

    select exists (
      select 1
      from pg_constraint constraints
      join pg_class parent on parent.oid = constraints.confrelid
      join pg_namespace parent_namespace on parent_namespace.oid = parent.relnamespace
      where constraints.contype = 'f'
        and constraints.conrelid = relation.table_oid
        and parent_namespace.nspname = 'public'
        and parent.relname = 'platform_projects'
    ) into has_project_fk;

    insert into reset_candidate_report values (
      relation.table_name,
      candidate_rows,
      has_project_fk
    );
  end loop;
end $review_direct_project_rows$;

select project_id, name, status, metadata->>'kind' as kind
from platform_projects
order by project_id;

select table_name, candidate_rows, project_fk_to_platform_projects
from reset_candidate_report
where candidate_rows > 0 or project_fk_to_platform_projects = false
order by candidate_rows desc, table_name;

select
  count(*) filter (where candidate_rows > 0)::integer as tables_with_candidates,
  coalesce(sum(candidate_rows), 0)::bigint as direct_candidate_rows,
  count(*) filter (where project_fk_to_platform_projects = false)::integer as project_tables_without_root_fk
from reset_candidate_report;

rollback;
