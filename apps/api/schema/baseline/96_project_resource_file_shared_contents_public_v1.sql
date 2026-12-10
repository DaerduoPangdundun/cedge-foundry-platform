-- File history and the current file view share sealed bytes within one resource.
create table public.platform_project_resource_file_contents (
  organization_id text not null,
  space_id text not null,
  namespace text not null,
  project_id text not null,
  resource_id text not null,
  sha256 text not null,
  content bytea not null,
  primary key (organization_id, space_id, namespace, project_id, resource_id, sha256),
  constraint platform_prf_contents_seal_check check (
    octet_length(content) <= 2097152 and encode(sha256(content), 'hex') = sha256
  )
);

alter table public.platform_project_resource_file_contents enable row level security;
alter table public.platform_project_resource_file_contents force row level security;
create policy platform_prf_contents_tenant_isolation on public.platform_project_resource_file_contents
  using (
    organization_id = public.platform_current_organization_id()
    and space_id = public.platform_current_space_id()
  )
  with check (
    organization_id = public.platform_current_organization_id()
    and space_id = public.platform_current_space_id()
  );
grant select, insert, delete on public.platform_project_resource_file_contents to foundry_platform_app;
revoke update on public.platform_project_resource_file_contents from foundry_platform_app;

alter table public.platform_project_resource_files
  add column shared_content_sha256 text,
  drop constraint platform_project_resource_files_storage_check,
  add constraint platform_project_resource_files_storage_check check (
    (storage_kind = 'postgres-bytea' and blob_ref is null and (
      (content is not null and shared_content_sha256 is null)
      or (content is null and shared_content_sha256 is not null and shared_content_sha256 = sha256
          and not blob_metadata ? 'inlineContentBase64')
    ))
    or (storage_kind = 'blob-ref' and blob_ref is not null and shared_content_sha256 is null)
  ),
  add constraint platform_prf_files_shared_content_fk
    foreign key (organization_id, space_id, namespace, project_id, resource_id, shared_content_sha256)
    references public.platform_project_resource_file_contents
      (organization_id, space_id, namespace, project_id, resource_id, sha256)
    on delete restrict;

alter table public.platform_project_resource_file_manifests
  add column shared_content_sha256 text,
  add constraint platform_prf_manifest_shared_content_check check (
    shared_content_sha256 is null
    or (storage_kind = 'postgres-bytea' and shared_content_sha256 = sha256
        and not blob_metadata ? 'inlineContentBase64')
  ),
  add constraint platform_prf_manifest_shared_content_fk
    foreign key (organization_id, space_id, namespace, project_id, resource_id, shared_content_sha256)
    references public.platform_project_resource_file_contents
      (organization_id, space_id, namespace, project_id, resource_id, sha256)
    on delete restrict;

create index platform_prf_files_shared_content_idx on public.platform_project_resource_files
  (organization_id, space_id, namespace, project_id, resource_id, shared_content_sha256)
  where shared_content_sha256 is not null;
create index platform_prf_manifest_shared_content_idx on public.platform_project_resource_file_manifests
  (organization_id, space_id, namespace, project_id, resource_id, shared_content_sha256)
  where shared_content_sha256 is not null;

create or replace function public.platform_store_project_resource_file_content(
  target_organization_id text, target_space_id text, target_namespace text,
  target_project_id text, target_resource_id text, expected_sha256 text, file_content bytea
) returns text
language plpgsql
set search_path = pg_catalog, pg_temp
as $$
begin
  insert into public.platform_project_resource_file_contents
    (organization_id, space_id, namespace, project_id, resource_id, sha256, content)
  values (target_organization_id, target_space_id, target_namespace,
    target_project_id, target_resource_id, expected_sha256, file_content)
  on conflict do nothing;
  if not exists (
    select 1 from public.platform_project_resource_file_contents stored
    where (stored.organization_id, stored.space_id, stored.namespace, stored.project_id, stored.resource_id, stored.sha256) =
      (target_organization_id, target_space_id, target_namespace, target_project_id, target_resource_id, expected_sha256)
      and stored.content = file_content
  ) then
    raise exception 'Project file content differs from the bytes sealed for this resource'
      using errcode = '23514';
  end if;
  return expected_sha256;
end
$$;

revoke execute on function public.platform_store_project_resource_file_content(text, text, text, text, text, text, bytea) from public;
grant execute on function public.platform_store_project_resource_file_content(text, text, text, text, text, text, bytea) to foundry_platform_app;
