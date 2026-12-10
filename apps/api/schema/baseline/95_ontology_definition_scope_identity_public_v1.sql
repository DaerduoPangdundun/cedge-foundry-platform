-- Keep every project/resource binding of a definition within one published revision.
alter table public.platform_ontology_definitions
  add column definition_scope text[] generated always as (
    array[coalesce(project_id, ''), coalesce(resource_id, ''), coalesce(resource_type, '')]
  ) stored;

alter table public.platform_ontology_definitions
  drop constraint platform_ontology_definitions_pkey,
  add constraint platform_ontology_definitions_pkey primary key
    (organization_id, space_id, namespace, status, draft_id, published_version, definition_type, definition_id, definition_scope);

drop index public.platform_ontology_definitions_published_idx;
create index platform_ontology_definitions_published_idx on public.platform_ontology_definitions
  (organization_id, space_id, namespace, status, published_at, draft_id, published_version, definition_type, definition_id, definition_scope);
