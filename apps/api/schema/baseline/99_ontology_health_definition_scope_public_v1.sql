-- Bind each health observation to the exact definition that was inspected.
alter table public.platform_ontology_health_observations
  add column resource_scope jsonb,
  add constraint platform_ontology_health_resource_scope_chk check (
    resource_scope is null or (
      jsonb_typeof(resource_scope) = 'object'
      and resource_scope - array['projectId', 'resourceId', 'resourceType'] = '{}'::jsonb
      and (not (resource_scope ? 'projectId') or jsonb_typeof(resource_scope -> 'projectId') = 'string')
      and (not (resource_scope ? 'resourceId') or jsonb_typeof(resource_scope -> 'resourceId') = 'string')
      and (not (resource_scope ? 'resourceType') or jsonb_typeof(resource_scope -> 'resourceType') = 'string')
    )
  );
