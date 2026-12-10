-- Foundry Config writes the same draft body to the immutable transaction and resource revision.
-- Keep the journal's sealed body and let resource revisions reference it by tenant and digest.
-- JSONB equality ignores numeric scale. Only backfill byte-identical canonical representations.
create trigger platform_transaction_payload_blobs_immutable_content
before update of organization_id, space_id, namespace, payload_digest, payload
on public.platform_transaction_payload_blobs
for each row execute function public.platform_reject_immutable_row_update();

alter table public.platform_resource_versions
  add column foundry_config_draft_body_digest text,
  add constraint platform_resource_versions_draft_body_storage_chk
    check (foundry_config_draft_body_digest is null or
      (kind_id = 'platform.foundry-config.draft' and body = '{}'::jsonb)),
  add constraint platform_resource_versions_draft_body_fk
    foreign key (organization_id, space_id, namespace, foundry_config_draft_body_digest)
    references public.platform_transaction_payload_blobs
      (organization_id, space_id, namespace, payload_digest) on delete restrict;

alter table public.platform_resource_versions
  disable trigger platform_resource_versions_immutable_update;

with draft_receipts as materialized (
  select organization_id, space_id, namespace, subject_id, requested_created_at, payload_digest
  from public.platform_transaction_idempotency
  where area = 'foundry-config' and stream = 'foundry-config'
    and transaction_type in ('APPEND', 'UPDATE') and payload_digest is not null
), matching_receipts as materialized (
  select version.organization_id, version.space_id, version.namespace, version.resource_id, version.revision,
         receipt.subject_id, receipt.payload_digest, version.body
  from public.platform_resource_versions version
  join draft_receipts receipt
    on (version.organization_id, version.space_id, version.namespace, version.resource_id, version.changed_at) =
       (receipt.organization_id, receipt.space_id, receipt.namespace,
        'foundry-config/draft/' || receipt.subject_id, receipt.requested_created_at)
  where version.kind_id = 'platform.foundry-config.draft'
), exact_versions as materialized (
  select matched.organization_id, matched.space_id, matched.namespace, matched.resource_id, matched.revision,
         min(matched.payload_digest) as payload_digest
  from matching_receipts matched
  join public.platform_transaction_payload_blobs blob
    on (blob.organization_id, blob.space_id, blob.namespace, blob.payload_digest) =
       (matched.organization_id, matched.space_id, matched.namespace, matched.payload_digest)
  where blob.payload ->> 'operationKind' = 'foundry-config.draft.upsert'
    and blob.payload #>> '{draft,draftId}' = matched.subject_id
    and (blob.payload -> 'draft')::text collate pg_catalog."C" = matched.body::text collate pg_catalog."C"
  group by matched.organization_id, matched.space_id, matched.namespace, matched.resource_id, matched.revision
)
update public.platform_resource_versions version
set body = '{}'::jsonb, foundry_config_draft_body_digest = exact_versions.payload_digest
from exact_versions
where (version.organization_id, version.space_id, version.namespace, version.resource_id, version.revision) =
      (exact_versions.organization_id, exact_versions.space_id, exact_versions.namespace,
       exact_versions.resource_id, exact_versions.revision);

alter table public.platform_resource_versions
  enable trigger platform_resource_versions_immutable_update;

create index platform_resource_versions_draft_body_idx
  on public.platform_resource_versions (organization_id, space_id, namespace, foundry_config_draft_body_digest)
  where foundry_config_draft_body_digest is not null;

create view public.platform_resource_version_records with (security_invoker = true) as
select version.organization_id, version.space_id, version.namespace, version.resource_id, version.revision,
       version.kind_id, version.project_id, version.name, version.status, version.schema_version,
       case when version.foundry_config_draft_body_digest is null then version.body else blob.payload -> 'draft' end as body,
       version.metadata, version.change_kind, version.changed_at, version.changed_by
from public.platform_resource_versions version
left join public.platform_transaction_payload_blobs blob
  on (blob.organization_id, blob.space_id, blob.namespace, blob.payload_digest) =
     (version.organization_id, version.space_id, version.namespace, version.foundry_config_draft_body_digest);
