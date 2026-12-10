-- Share stable Ontology draft fields without changing transaction digests or revision history.
alter table public.platform_transaction_payload_blobs
  add column foundry_config_fragment_digest text,
  add constraint platform_transaction_payload_foundry_fragment_shape_chk check (
    foundry_config_fragment_digest is null or (
      foundry_config_fragment_digest <> payload_digest
      and coalesce(payload ->> 'operationKind' = 'foundry-config.draft.upsert'
        and payload #>> '{draft,kind}' = 'ontology'
        and jsonb_typeof(payload -> 'draft') = 'object'
        and not ((payload -> 'draft') ?| array['payload','ontologyWorkingState','validation']), false)
    )
  ),
  add constraint platform_transaction_payload_foundry_fragment_fk
    foreign key (organization_id, space_id, namespace, foundry_config_fragment_digest)
    references public.platform_transaction_payload_blobs (organization_id, space_id, namespace, payload_digest)
    on delete restrict;

create index platform_transaction_payload_foundry_fragment_idx
  on public.platform_transaction_payload_blobs (organization_id, space_id, namespace, foundry_config_fragment_digest)
  where foundry_config_fragment_digest is not null;

create function public.platform_foundry_config_draft_fragment(draft jsonb) returns jsonb
language sql immutable strict set search_path = pg_catalog as $fn$
  select coalesce(jsonb_object_agg(field.key,field.value), '{}'::jsonb)
  from jsonb_each(draft) field
  where field.key in ('payload','ontologyWorkingState','validation')
$fn$;

create function public.platform_foundry_config_draft_fragment_digest(fragment jsonb) returns text
language sql immutable strict set search_path = pg_catalog as $fn$
  select encode(sha256(convert_to('foundry-config-static-fields-v1:' || fragment::text, 'UTF8')), 'hex')
$fn$;

create view public.platform_transaction_payload_records with (security_invoker = true) as
select stored.organization_id, stored.space_id, stored.namespace, stored.payload_digest,
       case when stored.foundry_config_fragment_digest is null then stored.payload
            else jsonb_set(stored.payload, '{draft}', (stored.payload -> 'draft') || fragment.payload, false)
       end as payload,
       stored.logical_bytes, stored.created_at
from public.platform_transaction_payload_blobs stored
left join public.platform_transaction_payload_blobs fragment
  on (fragment.organization_id,fragment.space_id,fragment.namespace,fragment.payload_digest) =
     (stored.organization_id,stored.space_id,stored.namespace,stored.foundry_config_fragment_digest);
grant select on public.platform_transaction_payload_records to foundry_platform_app;

-- Materialize only checksums and identities. Wide JSON never participates in a sort.
create temporary table platform_foundry_draft_fragment_backfill on commit drop as
select stored.organization_id, stored.space_id, stored.namespace, stored.payload_digest,
       public.platform_foundry_config_draft_fragment_digest(
         public.platform_foundry_config_draft_fragment(stored.payload -> 'draft')) as fragment_digest,
       pg_catalog.sha256(pg_catalog.jsonb_send(stored.payload)) as canonical_sha
from public.platform_transaction_payload_blobs stored
where stored.payload ->> 'operationKind' = 'foundry-config.draft.upsert'
  and stored.payload #>> '{draft,kind}' = 'ontology'
  and jsonb_typeof(stored.payload #> '{draft,payload}') = 'object';

with representative_keys as materialized (
  select distinct on (organization_id, space_id, namespace, fragment_digest)
         organization_id, space_id, namespace, fragment_digest, payload_digest
  from pg_temp.platform_foundry_draft_fragment_backfill
  order by organization_id, space_id, namespace, fragment_digest, payload_digest
)
insert into public.platform_transaction_payload_blobs
  (organization_id, space_id, namespace, payload_digest, payload, logical_bytes)
select keys.organization_id, keys.space_id, keys.namespace, keys.fragment_digest,
       fragment.body, octet_length(convert_to(fragment.body::text, 'UTF8'))
from representative_keys keys
join public.platform_transaction_payload_blobs stored using (organization_id, space_id, namespace, payload_digest)
cross join lateral (select public.platform_foundry_config_draft_fragment(stored.payload -> 'draft') as body) fragment
on conflict (organization_id, space_id, namespace, payload_digest) do nothing;

alter table public.platform_transaction_payload_blobs disable trigger platform_transaction_payload_blobs_immutable_content;

update public.platform_transaction_payload_blobs stored
set payload = jsonb_set(stored.payload, '{draft}',
        (stored.payload -> 'draft') - array['payload','ontologyWorkingState','validation'], false),
    foundry_config_fragment_digest = backfill.fragment_digest
from pg_temp.platform_foundry_draft_fragment_backfill backfill
where (stored.organization_id,stored.space_id,stored.namespace,stored.payload_digest) =
      (backfill.organization_id,backfill.space_id,backfill.namespace,backfill.payload_digest);

do $verify$
begin
  if exists (
    select 1
    from pg_temp.platform_foundry_draft_fragment_backfill backfill
    left join public.platform_transaction_payload_records restored
      using (organization_id,space_id,namespace,payload_digest)
    where pg_catalog.sha256(pg_catalog.jsonb_send(restored.payload)) is distinct from backfill.canonical_sha
  ) then
    raise exception 'Ontology draft fragment backfill changed a transaction payload';
  end if;
end
$verify$;

drop trigger platform_transaction_payload_blobs_immutable_content on public.platform_transaction_payload_blobs;
create trigger platform_transaction_payload_blobs_immutable_content
before update of organization_id, space_id, namespace, payload_digest, payload, foundry_config_fragment_digest
on public.platform_transaction_payload_blobs
for each row execute function public.platform_reject_immutable_row_update();

create function public.platform_share_foundry_config_draft_fragment() returns trigger
language plpgsql set search_path = pg_catalog as $fn$
declare
  body jsonb;
  existing_body jsonb;
begin
  if new.foundry_config_fragment_digest is not null then
    raise exception 'Foundry Config draft fragment references must be derived from the original payload';
  end if;
  if new.payload ->> 'operationKind' is distinct from 'foundry-config.draft.upsert'
     or new.payload #>> '{draft,kind}' is distinct from 'ontology'
     or jsonb_typeof(new.payload #> '{draft,payload}') is distinct from 'object' then
    return new;
  end if;

  body := public.platform_foundry_config_draft_fragment(new.payload -> 'draft');
  new.foundry_config_fragment_digest := public.platform_foundry_config_draft_fragment_digest(body);
  insert into public.platform_transaction_payload_blobs
    (organization_id,space_id,namespace,payload_digest,payload,logical_bytes)
  values (new.organization_id,new.space_id,new.namespace,new.foundry_config_fragment_digest,
          body,octet_length(convert_to(body::text,'UTF8')))
  on conflict (organization_id,space_id,namespace,payload_digest) do nothing;

  select fragment.payload into strict existing_body
  from public.platform_transaction_payload_blobs fragment
  where (fragment.organization_id,fragment.space_id,fragment.namespace,fragment.payload_digest) =
        (new.organization_id,new.space_id,new.namespace,new.foundry_config_fragment_digest)
    and fragment.foundry_config_fragment_digest is null
  for key share;
  if jsonb_send(existing_body) is distinct from jsonb_send(body) then
    raise exception 'Ontology draft fragment digest collision';
  end if;

  new.payload := jsonb_set(new.payload,'{draft}',
    (new.payload -> 'draft') - array['payload','ontologyWorkingState','validation'], false);
  return new;
end
$fn$;

create trigger platform_transaction_payload_share_foundry_draft
before insert on public.platform_transaction_payload_blobs
for each row execute function public.platform_share_foundry_config_draft_fragment();

-- The same table owns fragments. A retiring envelope can release a fragment
-- only after taking its row lock and checking all remaining references.
create function public.platform_release_foundry_config_draft_fragment() returns trigger
language plpgsql set search_path = pg_catalog as $fn$
begin
  perform 1
  from public.platform_transaction_payload_blobs fragment
  where (fragment.organization_id,fragment.space_id,fragment.namespace,fragment.payload_digest) =
    (old.organization_id,old.space_id,old.namespace,old.foundry_config_fragment_digest)
  for update skip locked;
  if not found then return null; end if;
  delete from public.platform_transaction_payload_blobs fragment
  where (fragment.organization_id,fragment.space_id,fragment.namespace,fragment.payload_digest) =
    (old.organization_id,old.space_id,old.namespace,old.foundry_config_fragment_digest)
    and not exists (
      select 1 from public.platform_transaction_payload_blobs envelope
      where (envelope.organization_id,envelope.space_id,envelope.namespace,envelope.foundry_config_fragment_digest) =
        (fragment.organization_id,fragment.space_id,fragment.namespace,fragment.payload_digest)
    )
    and not exists (
      select 1 from public.platform_transactions transaction_row
      where (transaction_row.organization_id,transaction_row.space_id,transaction_row.namespace,transaction_row.payload_digest) =
        (fragment.organization_id,fragment.space_id,fragment.namespace,fragment.payload_digest)
    )
    and not exists (
      select 1 from public.platform_resource_versions version
      where (version.organization_id,version.space_id,version.namespace,version.foundry_config_draft_body_digest) =
        (fragment.organization_id,fragment.space_id,fragment.namespace,fragment.payload_digest)
    );
  return null;
end
$fn$;

create trigger platform_transaction_payload_release_foundry_draft
after delete on public.platform_transaction_payload_blobs
for each row when (old.foundry_config_fragment_digest is not null)
execute function public.platform_release_foundry_config_draft_fragment();

create or replace view public.platform_transaction_records
with (security_invoker = true)
as
select transactions.transaction_seq,
       transactions.organization_id,
       transactions.space_id,
       transactions.namespace,
       transactions.area,
       transactions.stream,
       transactions.transaction_id,
       transactions.transaction_type,
       transactions.subject_id,
       coalesce(transactions.payload, payloads.payload) as payload,
       transactions.payload_digest,
       transactions.created_at,
       transactions.created_by
from platform_transactions transactions
left join public.platform_transaction_payload_records payloads
  on payloads.organization_id = transactions.organization_id
 and payloads.space_id = transactions.space_id
 and payloads.namespace = transactions.namespace
 and payloads.payload_digest = transactions.payload_digest;

create or replace view public.platform_transaction_receipts
with (security_invoker = true)
as
select receipts.organization_id,
       receipts.space_id,
       receipts.namespace,
       receipts.area,
       receipts.stream,
       receipts.transaction_id,
       receipts.transaction_seq,
       coalesce(receipts.transaction_type, legacy.transaction_type) as transaction_type,
       coalesce(receipts.subject_id, legacy.subject_id) as subject_id,
       coalesce(receipt_payload.payload, legacy.payload) as payload,
       coalesce(receipts.payload_digest, legacy.payload_digest) as payload_digest,
       receipts.ledger_created_at as created_at,
       coalesce(receipts.ledger_created_by, legacy.created_by) as created_by,
       receipts.requested_created_at,
       receipts.claimed_at
from platform_transaction_idempotency receipts
left join public.platform_transaction_payload_records receipt_payload
  on receipt_payload.organization_id = receipts.organization_id
 and receipt_payload.space_id = receipts.space_id
 and receipt_payload.namespace = receipts.namespace
 and receipt_payload.payload_digest = receipts.payload_digest
left join platform_transaction_records legacy
  on legacy.organization_id = receipts.organization_id
 and legacy.space_id = receipts.space_id
 and legacy.namespace = receipts.namespace
 and legacy.area = receipts.area
 and legacy.stream = receipts.stream
 and legacy.transaction_id = receipts.transaction_id
 and legacy.transaction_seq = receipts.transaction_seq
 and legacy.created_at = receipts.ledger_created_at
 and receipts.payload_digest is null;

create or replace view public.platform_transaction_payload_gc_candidates
with (security_invoker = true)
as
select payloads.organization_id,
       payloads.space_id,
       payloads.namespace,
       payloads.payload_digest,
       payloads.logical_bytes,
       payloads.created_at,
       count(receipts.transaction_id)::bigint as receipt_references
from platform_transaction_payload_blobs payloads
left join platform_transaction_idempotency receipts
  on receipts.organization_id = payloads.organization_id
 and receipts.space_id = payloads.space_id
 and receipts.namespace = payloads.namespace
 and receipts.payload_digest = payloads.payload_digest
where not exists (
  select 1
  from platform_transactions transactions
  where transactions.organization_id = payloads.organization_id
    and transactions.space_id = payloads.space_id
    and transactions.namespace = payloads.namespace
    and transactions.payload_digest = payloads.payload_digest
)
and not exists (
  select 1 from public.platform_transaction_payload_blobs envelope
  where (envelope.organization_id,envelope.space_id,envelope.namespace,envelope.foundry_config_fragment_digest) =
    (payloads.organization_id,payloads.space_id,payloads.namespace,payloads.payload_digest)
)
and not exists (
  select 1 from public.platform_resource_versions version
  where (version.organization_id,version.space_id,version.namespace,version.foundry_config_draft_body_digest) =
    (payloads.organization_id,payloads.space_id,payloads.namespace,payloads.payload_digest)
)
group by payloads.organization_id,
         payloads.space_id,
         payloads.namespace,
         payloads.payload_digest,
         payloads.logical_bytes,
         payloads.created_at;

create or replace view public.platform_resource_version_records with (security_invoker = true) as
select version.organization_id, version.space_id, version.namespace, version.resource_id, version.revision,
       version.kind_id, version.project_id, version.name, version.status, version.schema_version,
       case when version.foundry_config_draft_body_digest is null then version.body else blob.payload -> 'draft' end as body,
       version.metadata, version.change_kind, version.changed_at, version.changed_by
from public.platform_resource_versions version
left join public.platform_transaction_payload_records blob
  on (blob.organization_id, blob.space_id, blob.namespace, blob.payload_digest) =
     (version.organization_id, version.space_id, version.namespace, version.foundry_config_draft_body_digest);
