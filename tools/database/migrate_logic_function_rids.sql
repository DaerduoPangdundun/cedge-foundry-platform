\set ON_ERROR_STOP on

begin;
select pg_advisory_xact_lock(2051700824);

create temporary table logic_function_rid_map (
  old_id text primary key,
  new_id text not null unique
) on commit drop;

insert into logic_function_rid_map (old_id, new_id)
select old_id,
       regexp_replace(
         old_id,
         '^logic\.published\.logic-draft-',
         'ri.cedgeco.main.logic-function.'
       )
from (
  select published_function_id as old_id
  from platform_logic_drafts
  where published_function_id like 'logic.published.%'
  union
  select function_id
  from platform_logic_function_versions
  where function_id like 'logic.published.%'
) legacy;

do $$
begin
  if exists (
    select 1
    from logic_function_rid_map
    where old_id !~ '^logic\.published\.logic-draft-[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
  ) then
    raise exception 'unsupported legacy Function identity; migration aborted';
  end if;

  if exists (
    select 1
    from platform_logic_function_versions legacy
    join logic_function_rid_map mapping on mapping.old_id = legacy.function_id
    join platform_logic_function_versions canonical
      on canonical.organization_id = legacy.organization_id
     and canonical.space_id = legacy.space_id
     and canonical.namespace = legacy.namespace
     and canonical.function_id = mapping.new_id
     and canonical.version = legacy.version
  ) then
    raise exception 'canonical Function version already exists; migration aborted';
  end if;
end
$$;

create function pg_temp.migrate_logic_function_rids(value jsonb)
returns jsonb
language plpgsql
strict
as $$
declare
  migrated text := value::text;
  mapping record;
begin
  for mapping in select old_id, new_id from logic_function_rid_map order by old_id loop
    migrated := replace(migrated, mapping.old_id, mapping.new_id);
  end loop;
  return migrated::jsonb;
end
$$;

update platform_logic_drafts drafts
set published_function_id = mapping.new_id,
    payload = jsonb_set(
      pg_temp.migrate_logic_function_rids(drafts.payload),
      '{definition,resourceScope}',
      '"project"'::jsonb,
      true
    )
from logic_function_rid_map mapping
where drafts.published_function_id = mapping.old_id;

update platform_logic_function_versions versions
set function_id = mapping.new_id,
    family_id = case when versions.family_id = mapping.old_id then mapping.new_id else versions.family_id end,
    payload = jsonb_set(
      pg_temp.migrate_logic_function_rids(versions.payload),
      '{definition,resourceScope}',
      '"project"'::jsonb,
      true
    )
from logic_function_rid_map mapping
where versions.function_id = mapping.old_id;

update platform_logic_eval_comparisons records
set function_id = mapping.new_id,
    payload = pg_temp.migrate_logic_function_rids(records.payload)
from logic_function_rid_map mapping
where records.function_id = mapping.old_id;

update platform_logic_function_monitors records
set function_id = mapping.new_id,
    payload = pg_temp.migrate_logic_function_rids(records.payload)
from logic_function_rid_map mapping
where records.function_id = mapping.old_id;

update platform_logic_function_monitoring_alerts records
set function_id = mapping.new_id,
    payload = pg_temp.migrate_logic_function_rids(records.payload)
from logic_function_rid_map mapping
where records.function_id = mapping.old_id;

update platform_logic_function_monitoring_alert_events records
set function_id = mapping.new_id,
    payload = pg_temp.migrate_logic_function_rids(records.payload)
from logic_function_rid_map mapping
where records.function_id = mapping.old_id;

update platform_logic_function_alert_subscriptions records
set function_id = mapping.new_id,
    payload = pg_temp.migrate_logic_function_rids(records.payload)
from logic_function_rid_map mapping
where records.function_id = mapping.old_id;

update platform_logic_function_alert_notifications records
set function_id = mapping.new_id,
    payload = pg_temp.migrate_logic_function_rids(records.payload)
from logic_function_rid_map mapping
where records.function_id = mapping.old_id;

with migrated_resources as (
  update platform_resources
  set body = pg_temp.migrate_logic_function_rids(body),
      metadata = pg_temp.migrate_logic_function_rids(metadata),
      revision = revision + 1,
      updated_at = now(),
      updated_by = 'system:logic-function-rid-migration'
  where body::text like '%logic.published.%'
     or metadata::text like '%logic.published.%'
  returning *
)
insert into platform_resource_versions (
  organization_id,
  space_id,
  namespace,
  resource_id,
  revision,
  kind_id,
  project_id,
  name,
  status,
  schema_version,
  body,
  metadata,
  change_kind,
  changed_at,
  changed_by
)
select organization_id,
       space_id,
       namespace,
       resource_id,
       revision,
       kind_id,
       project_id,
       name,
       status,
       schema_version,
       body,
       metadata,
       'updated',
       updated_at,
       updated_by
from migrated_resources;

update platform_agent_drafts
set payload = pg_temp.migrate_logic_function_rids(payload)
where payload::text like '%logic.published.%';

do $$
begin
  if exists (select 1 from platform_logic_drafts where published_function_id like 'logic.published.%')
    or exists (select 1 from platform_logic_function_versions where function_id like 'logic.published.%' or family_id like 'logic.published.%')
    or exists (select 1 from platform_logic_eval_comparisons where function_id like 'logic.published.%')
    or exists (select 1 from platform_logic_function_monitors where function_id like 'logic.published.%')
    or exists (select 1 from platform_logic_function_monitoring_alerts where function_id like 'logic.published.%')
    or exists (select 1 from platform_logic_function_monitoring_alert_events where function_id like 'logic.published.%')
    or exists (select 1 from platform_logic_function_alert_subscriptions where function_id like 'logic.published.%')
    or exists (select 1 from platform_logic_function_alert_notifications where function_id like 'logic.published.%')
    or exists (select 1 from platform_resources where body::text like '%logic.published.%' or metadata::text like '%logic.published.%')
    or exists (select 1 from platform_agent_drafts where payload::text like '%logic.published.%')
  then
    raise exception 'legacy active Function references remain; migration rolled back';
  end if;
end
$$;

select old_id, new_id from logic_function_rid_map order by old_id;
commit;
