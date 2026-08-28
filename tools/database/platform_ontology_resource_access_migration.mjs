const BACKUP_SHA256 = /^[0-9A-F]{64}$/u;

function optionValue(args, name) {
  const index = args.indexOf(name);
  const value = index >= 0 ? args[index + 1] : undefined;
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

export function parseOntologyResourceAccessMigrationArgs(args) {
  const apply = args.includes("--apply");
  const acknowledgeMaintenanceWindow = args.includes("--acknowledge-maintenance-window");
  const expectedBackupSha256 = optionValue(args, "--expect-backup-sha256")?.toUpperCase();
  const known = new Set([
    "--apply",
    "--acknowledge-maintenance-window",
    "--expect-backup-sha256",
    "--policy",
    "--help",
    "-h"
  ]);
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (!known.has(arg)) throw new Error(`Unknown argument: ${arg}`);
    if (arg === "--expect-backup-sha256" || arg === "--policy") index += 1;
  }
  if (expectedBackupSha256 && !BACKUP_SHA256.test(expectedBackupSha256)) {
    throw new Error("--expect-backup-sha256 must be exactly 64 hexadecimal characters");
  }
  if (apply && !expectedBackupSha256) throw new Error("--apply requires --expect-backup-sha256");
  if (apply && !acknowledgeMaintenanceWindow) throw new Error("--apply requires --acknowledge-maintenance-window");
  if (!apply && acknowledgeMaintenanceWindow) {
    throw new Error("--acknowledge-maintenance-window is only valid with --apply");
  }
  return {
    apply,
    acknowledgeMaintenanceWindow,
    expectedBackupSha256,
    policyPath: optionValue(args, "--policy")
  };
}

export function assertOntologyResourceAccessMigrationProtection(inventory, expectedBackupSha256) {
  if (!inventory?.summary?.protectionReady) {
    throw new Error("Ontology resource ACL migration requires current PostgreSQL backup protectionReady=true");
  }
  const newest = inventory.backups?.[0];
  if (!newest?.encrypted || !newest.verified || !newest.verification?.allMatched) {
    throw new Error("Ontology resource ACL migration requires an encrypted, isolated-restore verified newest backup");
  }
  if (newest.verification.continuityStatus !== "verified" || newest.verification.continuityMatched !== true) {
    throw new Error("Ontology resource ACL migration requires verified business-continuity anchors");
  }
  const actual = String(newest.sha256 ?? newest.verification.sha256 ?? "").toUpperCase();
  if (!actual || actual !== String(expectedBackupSha256 ?? "").toUpperCase()) {
    throw new Error("Ontology resource ACL migration backup SHA-256 does not match --expect-backup-sha256");
  }
  return {
    filename: newest.filename,
    sha256: actual,
    createdAt: newest.createdAt,
    verifiedAt: newest.verification.verifiedAt,
    evidencePath: newest.verification.evidencePath
  };
}

export const ontologyResourceAccessMigrationAuditSql = `with embedded as (
  select project.organization_id,
         project.space_id,
         project.namespace,
         project.project_id,
         policy.value as policy,
         policy.ordinality
  from platform_projects project
  cross join lateral jsonb_array_elements(
    case when jsonb_typeof(project.payload -> 'ontologyResourceAccess') = 'array'
      then project.payload -> 'ontologyResourceAccess' else '[]'::jsonb end
  ) with ordinality as policy(value, ordinality)
), policy_rows as (
  select embedded.*,
         policy ->> 'resourceKind' as resource_kind,
         policy ->> 'resourceId' as resource_id,
         policy ->> 'inheritance' as inheritance,
         coalesce(jsonb_typeof(policy) = 'object'
           and policy ->> 'resourceKind' in (
             'ontology', 'object_type', 'action_type', 'link_type', 'data_source',
             'source_mapping', 'query_pattern', 'shared_property', 'group',
             'interface', 'value_type', 'ontology_code_repository'
           )
           and policy ->> 'inheritance' in ('project', 'restricted')
           and length(policy ->> 'resourceId') between 1 and 512
           and policy ->> 'resourceId' = btrim(policy ->> 'resourceId'), false) as valid
  from embedded
), grant_rows as (
  select policy_rows.*,
         grant_value.value as grant_value
  from policy_rows
  cross join lateral jsonb_array_elements(
    case when jsonb_typeof(policy_rows.policy -> 'grants') = 'array'
      then policy_rows.policy -> 'grants' else '[]'::jsonb end
  ) grant_value(value)
), capability_rows as (
  select grant_rows.*,
         capability.value as capability
  from grant_rows
  cross join lateral jsonb_array_elements_text(
    case when jsonb_typeof(grant_rows.grant_value -> 'capabilities') = 'array'
      then grant_rows.grant_value -> 'capabilities' else '[]'::jsonb end
  ) capability(value)
)
select (select count(*) from policy_rows)::text as embedded_policies,
       (select count(*) from platform_projects
         where payload ? 'ontologyResourceAccess'
           and jsonb_typeof(payload -> 'ontologyResourceAccess') <> 'array')::text as invalid_policy_containers,
       (select count(*) from policy_rows where not valid)::text as invalid_policies,
       (select count(*) from (
          select organization_id, space_id, namespace, project_id, resource_kind, lower(resource_id)
          from policy_rows where valid
          group by organization_id, space_id, namespace, project_id, resource_kind, lower(resource_id)
          having count(*) > 1
        ) duplicates)::text as duplicate_policy_keys,
       (select count(*) from grant_rows)::text as embedded_grants,
       (select count(*) from grant_rows
         where not valid
            or coalesce(jsonb_typeof(grant_value) <> 'object', true)
            or not (length(grant_value ->> 'principalId') between 1 and 512)
            or grant_value ->> 'principalId' <> btrim(grant_value ->> 'principalId')
            or coalesce(jsonb_typeof(grant_value -> 'capabilities') <> 'array', true))::text as invalid_grants,
       (select count(*) from capability_rows
         where capability not in ('view', 'ontology.edit', 'ontology.review', 'ontology.publish', 'ontology.object-security.manage'))::text
         as invalid_capabilities,
       (select count(*) from (
          select organization_id, space_id, namespace, project_id, resource_kind, lower(resource_id),
                 lower(grant_value ->> 'principalId'), capability
          from capability_rows
          where valid
            and length(grant_value ->> 'principalId') between 1 and 512
            and capability in ('view', 'ontology.edit', 'ontology.review', 'ontology.publish', 'ontology.object-security.manage')
          group by organization_id, space_id, namespace, project_id, resource_kind, lower(resource_id),
                   lower(grant_value ->> 'principalId'), capability
          having count(*) > 1
        ) duplicates)::text as duplicate_grant_keys,
       (select count(*) from policy_rows source
         where source.valid and not exists (
           select 1 from platform_project_ontology_resource_access_policies target
           where target.organization_id = source.organization_id
             and target.space_id = source.space_id
             and target.namespace = source.namespace
             and target.project_id = source.project_id
             and target.resource_kind = source.resource_kind
             and target.resource_id_key = lower(source.resource_id)
         ))::text as policies_not_materialized`;

export const ontologyResourceAccessMigrationApplySql = `with policy_rows as (
  select project.organization_id,
         project.space_id,
         project.namespace,
         project.project_id,
         policy.value as policy,
         policy.value ->> 'resourceKind' as resource_kind,
         policy.value ->> 'resourceId' as resource_id,
         policy.value ->> 'inheritance' as inheritance
  from platform_projects project
  cross join lateral jsonb_array_elements(
    case when jsonb_typeof(project.payload -> 'ontologyResourceAccess') = 'array'
      then project.payload -> 'ontologyResourceAccess' else '[]'::jsonb end
  ) policy(value)
), inserted_policies as (
  insert into platform_project_ontology_resource_access_policies
    (organization_id, space_id, namespace, project_id, resource_kind, resource_id,
     inheritance, revision, updated_at, updated_by)
  select organization_id, space_id, namespace, project_id, resource_kind, resource_id,
         inheritance, 1, now(), 'ontology-resource-access-migration'
  from policy_rows
  on conflict do nothing
  returning organization_id, space_id, namespace, project_id, resource_kind, resource_id, resource_id_key
), inserted_grants as (
  insert into platform_project_ontology_resource_access_grants
    (organization_id, space_id, namespace, project_id, resource_kind, resource_id_key, principal_id, capability)
  select source.organization_id,
         source.space_id,
         source.namespace,
         source.project_id,
         source.resource_kind,
         inserted.resource_id_key,
         grant_value.value ->> 'principalId',
         capability.value
  from policy_rows source
  join inserted_policies inserted
    on inserted.organization_id = source.organization_id
   and inserted.space_id = source.space_id
   and inserted.namespace = source.namespace
   and inserted.project_id = source.project_id
   and inserted.resource_kind = source.resource_kind
   and inserted.resource_id_key = lower(source.resource_id)
  cross join lateral jsonb_array_elements(source.policy -> 'grants') grant_value(value)
  cross join lateral jsonb_array_elements_text(grant_value.value -> 'capabilities') capability(value)
  where source.inheritance = 'restricted'
  on conflict do nothing
  returning 1
)
select (select count(*) from inserted_policies)::integer as inserted_policies,
       (select count(*) from inserted_grants)::integer as inserted_grants`;

export function ontologyResourceAccessMigrationAudit(row) {
  const numeric = (value) => Number(value ?? 0);
  return {
    embeddedPolicies: numeric(row?.embedded_policies),
    invalidPolicyContainers: numeric(row?.invalid_policy_containers),
    invalidPolicies: numeric(row?.invalid_policies),
    duplicatePolicyKeys: numeric(row?.duplicate_policy_keys),
    embeddedGrants: numeric(row?.embedded_grants),
    invalidGrants: numeric(row?.invalid_grants),
    invalidCapabilities: numeric(row?.invalid_capabilities),
    duplicateGrantKeys: numeric(row?.duplicate_grant_keys),
    policiesNotMaterialized: numeric(row?.policies_not_materialized)
  };
}

export function assertOntologyResourceAccessMigrationAudit(audit) {
  if (audit.invalidPolicyContainers || audit.invalidPolicies || audit.duplicatePolicyKeys
    || audit.invalidGrants || audit.invalidCapabilities || audit.duplicateGrantKeys) {
    throw new Error("Ontology resource ACL migration audit found invalid or duplicate embedded policies");
  }
}
