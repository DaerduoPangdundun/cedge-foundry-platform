-- Restrict the payload record access path to schema governance and lineage proofs.
create index platform_dataset_kernel_governance_record_replacement_idx
  on public.platform_dataset_kernel_primitives
    (organization_id, space_id, namespace, primitive_type, payload_record_id, updated_at desc, primitive_id desc)
  where ((payload_record_id is not null) and (primitive_type = any (array['platform_storage_kernel.primitive.schema_governance',
    'platform_storage_kernel.primitive.lineage_contract'])));

drop index public.platform_dataset_kernel_governance_record_idx;
alter index public.platform_dataset_kernel_governance_record_replacement_idx
  rename to platform_dataset_kernel_governance_record_idx;
