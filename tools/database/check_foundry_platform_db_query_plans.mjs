import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import pg from "pg";

import { resolveRepoRoot } from "./check_foundry_platform_db_schema.mjs";

const { Pool } = pg;

const DEFAULT_ORGANIZATION_ID = "platform";
const DEFAULT_SPACE_ID = "platform-default";
const DEFAULT_NAMESPACE = "foundry";
const DEFAULT_PROJECT_ID = "project-1";
const DEFAULT_RESOURCE_ID = "resource-1";
const DEFAULT_RESOURCE_TYPE = "dataset";
const DEFAULT_PROJECT_STATUS = "active";
const DEFAULT_RESOURCE_STATUS = "active";
const DEFAULT_USER_ID = "user-1";
const DEFAULT_AUTH_REALM_ID = "internal";
const DEFAULT_GROUP_ID = "group-1";
const DEFAULT_SERVICE_ACCOUNT_ID = "service-account-1";
const DEFAULT_SESSION_ID = "session-1";
const DEFAULT_CODE_REPO_ID = "runtime-config";
const DEFAULT_AGENT_ID = "agent-1";
const DEFAULT_RUNTIME_ID = "runtime-1";
const DEFAULT_BLOB_REF = "blob:query-plan-probe";
const DEFAULT_FILE_TRANSACTION_ID = "manifest-transaction-10";
const DEFAULT_MATERIALIZATION_ID = "project-resource-compaction:project-1:resource-1";
const DEFAULT_TARGET_KIND = "project_resource";

export const hotQueryPlanChecks = [
  {
    id: "object-index-type-page",
    label: "Object index object-type keyset page",
    purpose: "List object IDs by object type, updated cursor, and latest snapshot",
    expectedIndexes: ["platform_indexed_objects_type_updated_idx"],
    watchedRelations: ["platform_indexed_objects"],
    sql: `select object_id, updated_at
from platform_indexed_objects
where organization_id = $1 and space_id = $2 and namespace = $3
  and snapshot_id = latest_object_index_snapshot_id($1, $2, $3)
  and object_type_id = $4
  and (updated_at < $5::timestamptz or (updated_at = $5::timestamptz and object_id < $6))
order by updated_at desc, object_id desc
limit $7`,
    params: [
      DEFAULT_ORGANIZATION_ID,
      DEFAULT_SPACE_ID,
      DEFAULT_NAMESPACE,
      "Part",
      "9999-12-31T00:00:00.000Z",
      "zzzzzzzz",
      100
    ]
  },
  {
    id: "object-index-project-type-counts",
    label: "Object index project object-type counts",
    purpose: "Count latest-snapshot object types for one project without reading wide object payloads",
    expectedIndexes: [],
    expectedFunctions: ["platform_count_indexed_object_types_by_source_prefix"],
    watchedRelations: ["platform_indexed_objects"],
    sql: `select object_type_id, object_count
from platform_count_indexed_object_types_by_source_prefix($1, $2, $3, $4)`,
    params: [
      DEFAULT_ORGANIZATION_ID,
      DEFAULT_SPACE_ID,
      DEFAULT_NAMESPACE,
      `dataset:${encodeURIComponent(DEFAULT_PROJECT_ID)}:`
    ]
  },
  {
    id: "object-index-search-text",
    label: "Object index text search",
    purpose: "Search indexed object text through the tenant-safe owner candidate function",
    expectedIndexes: ["platform_indexed_objects_search_scope_gin_idx"],
    expectedFunctions: ["platform_search_indexed_object_keys_like"],
    disableIndexScan: true,
    watchedRelations: ["platform_indexed_objects"],
    sql: `with tenant_context as materialized (
  select set_config('foundry.organization_id', $1::text, true),
         set_config('foundry.space_id', $2::text, true)
)
select object_key
from tenant_context
cross join lateral platform_search_indexed_object_keys_like($3, $4, $5)
limit $6`,
    params: [
      DEFAULT_ORGANIZATION_ID,
      DEFAULT_SPACE_ID,
      DEFAULT_NAMESPACE,
      "query-plan-probe-snapshot",
      "%needle%",
      100
    ]
  },
  {
    id: "object-links-source-traversal",
    label: "Object link source traversal",
    purpose: "Traverse outbound object links from a source object",
    expectedIndexes: ["platform_object_links_source_idx"],
    watchedRelations: ["platform_object_links"],
    sql: `select payload
from platform_object_links
where organization_id = $1 and space_id = $2 and namespace = $3
  and snapshot_id = latest_object_index_snapshot_id($1, $2, $3)
  and source_object_type_id = $4
  and source_object_id = $5
  and link_type_id = $6
order by updated_at desc, target_object_id desc, source_object_id desc
limit $7`,
    params: [
      DEFAULT_ORGANIZATION_ID,
      DEFAULT_SPACE_ID,
      DEFAULT_NAMESPACE,
      "Part",
      "part-1",
      "Part.uses.Part",
      100
    ]
  },
  {
    id: "object-links-target-traversal",
    label: "Object link target traversal",
    purpose: "Traverse inbound object links to a target object",
    expectedIndexes: ["platform_object_links_target_idx"],
    watchedRelations: ["platform_object_links"],
    sql: `select payload
from platform_object_links
where organization_id = $1 and space_id = $2 and namespace = $3
  and snapshot_id = latest_object_index_snapshot_id($1, $2, $3)
  and target_object_type_id = $4
  and target_object_id = $5
  and link_type_id = $6
order by updated_at desc, source_object_id desc
limit $7`,
    params: [
      DEFAULT_ORGANIZATION_ID,
      DEFAULT_SPACE_ID,
      DEFAULT_NAMESPACE,
      "Part",
      "part-2",
      "Part.uses.Part",
      100
    ]
  },
  {
    id: "object-set-members-page",
    label: "ObjectSet member page",
    purpose: "Read materialized ObjectSet members by collection and ordinal page",
    expectedIndexes: ["platform_object_set_members_pkey"],
    watchedRelations: ["platform_object_set_members"],
    sql: `select collection_kind, object_set_id, object_type_id, object_id, ordinal
from platform_object_set_members
where organization_id = $1 and space_id = $2 and namespace = $3
  and collection_kind = $4
  and object_set_id = $5
order by ordinal asc
limit $6`,
    params: [
      DEFAULT_ORGANIZATION_ID,
      DEFAULT_SPACE_ID,
      DEFAULT_NAMESPACE,
      "saved_object_set",
      "object-set-1",
      100
    ]
  },
  {
    id: "object-set-materialization-search",
    label: "ObjectSet materialization text search",
    purpose: "Scan indexed object candidates through the tenant-safe regex function",
    expectedIndexes: ["platform_indexed_objects_search_scope_gin_idx"],
    expectedFunctions: ["platform_search_indexed_object_keys_regex"],
    disableIndexScan: true,
    watchedRelations: ["platform_indexed_objects"],
    sql: `with tenant_context as materialized (
  select set_config('foundry.organization_id', $1::text, true),
         set_config('foundry.space_id', $2::text, true)
)
select object_key
from tenant_context
cross join lateral platform_search_indexed_object_keys_regex($3, $4, $5)
limit $6`,
    params: [
      DEFAULT_ORGANIZATION_ID,
      DEFAULT_SPACE_ID,
      DEFAULT_NAMESPACE,
      "query-plan-probe-snapshot",
      "%needle%",
      100
    ]
  },
  {
    id: "object-set-members-object-lookup",
    label: "ObjectSet member object lookup",
    purpose: "Find materialized ObjectSet memberships for one object",
    expectedIndexes: ["platform_object_set_members_object_idx"],
    acceptedSmallTableFallbackIndexes: ["platform_object_set_members_pkey"],
    watchedRelations: ["platform_object_set_members"],
    sql: `select collection_kind, object_set_id, object_type_id, object_id
from platform_object_set_members
where organization_id = $1 and space_id = $2 and namespace = $3
  and object_type_id = $4
  and object_id = $5
  and collection_kind = $6
order by object_set_id asc, ordinal asc
limit $7`,
    params: [
      DEFAULT_ORGANIZATION_ID,
      DEFAULT_SPACE_ID,
      DEFAULT_NAMESPACE,
      "Part",
      "part-1",
      "saved_object_set",
      100
    ]
  },
  {
    id: "projects-status-page",
    label: "Project status page",
    purpose: "List projects by status and updated cursor",
    expectedIndexes: ["platform_projects_status_updated_idx"],
    watchedRelations: ["platform_projects"],
    sql: `select payload
from platform_projects
where organization_id = $1 and space_id = $2 and namespace = $3
  and status = $4
order by updated_at desc, project_id desc
limit $5`,
    params: [
      DEFAULT_ORGANIZATION_ID,
      DEFAULT_SPACE_ID,
      DEFAULT_NAMESPACE,
      DEFAULT_PROJECT_STATUS,
      100
    ]
  },
  {
    id: "marketplace-installations-project-product-active-page",
    label: "Marketplace active installations by project and product",
    purpose: "Page active Marketplace installations for auto-upgrade and singleton checks without scanning installation history",
    expectedIndexes: ["platform_marketplace_installations_project_product_idx"],
    watchedRelations: ["platform_marketplace_installations"],
    sql: `select payload, installed_at, installation_id
from platform_marketplace_installations
where organization_id = $1 and space_id = $2 and namespace = $3
  and project_id = $4 and product_id = $5
  and status = any($6::text[])
  and (installed_at < $7::timestamptz
    or (installed_at = $7::timestamptz and installation_id < $8))
order by installed_at desc, installation_id desc
limit $9`,
    params: [
      DEFAULT_ORGANIZATION_ID,
      DEFAULT_SPACE_ID,
      DEFAULT_NAMESPACE,
      DEFAULT_PROJECT_ID,
      "product-1",
      ["installing", "installed", "uninstalling", "failed"],
      "9999-12-31T00:00:00.000Z",
      "zzzzzzzz",
      501
    ]
  },
  {
    id: "marketplace-installation-exact-id",
    label: "Marketplace exact installation lookup",
    purpose: "Resolve an idempotency or transition source installation without scanning project history",
    expectedIndexes: ["platform_marketplace_installations_pkey"],
    acceptedSmallTableFallbackIndexes: [
      "platform_marketplace_installations_project_product_idx",
      "platform_marketplace_installations_installed_idx"
    ],
    acceptedSmallTableFallbackMaxPlanRows: 20,
    watchedRelations: ["platform_marketplace_installations"],
    sql: `select payload, installed_at, installation_id
from platform_marketplace_installations
where organization_id = $1 and space_id = $2 and namespace = $3
  and installation_id = $4
order by organization_id, space_id, namespace, installation_id
limit $5`,
    params: [
      DEFAULT_ORGANIZATION_ID,
      DEFAULT_SPACE_ID,
      DEFAULT_NAMESPACE,
      "installation-1",
      1
    ]
  },
  {
    id: "marketplace-catalog-projection-page",
    label: "Marketplace catalog projection keyset page",
    purpose: "Page tenant-scoped current Marketplace catalog metadata without scanning publication history",
    expectedIndexes: ["platform_marketplace_catalog_projection_pkey"],
    watchedRelations: ["platform_marketplace_catalog_projection"],
    sql: `select entry_kind, entry_id, source_record_id, source_draft_id,
       source_published_version, published_at, published_by, payload
from platform_marketplace_catalog_projection
where organization_id = $1 and space_id = $2 and namespace = $3
  and (entry_kind > $4
    or (entry_kind = $4 and entry_id > $5))
order by entry_kind, entry_id
limit $6`,
    params: [
      DEFAULT_ORGANIZATION_ID,
      DEFAULT_SPACE_ID,
      DEFAULT_NAMESPACE,
      "product",
      "",
      5001
    ]
  },
  {
    id: "marketplace-publication-source-history-page",
    label: "Marketplace publication source history bounded page",
    purpose: "Discover old Marketplace publication sources through the tenant-scoped resource retention index before reference checks",
    expectedIndexes: ["platform_resources_kind_updated_idx"],
    acceptedSmallTableFallbackIndexes: ["platform_resources_pkey"],
    acceptedSmallTableFallbackMaxPlanRows: 20,
    watchedRelations: ["platform_resources"],
    sql: `select resource_id, metadata ->> 'recordId' as source_record_id, updated_at
from platform_resources
where organization_id = $1 and space_id = $2 and namespace = $3
  and kind_id = $4
  and status = 'active'
  and updated_at < $5::timestamptz
  and body -> 'payload' ?| $6::text[]
  and nullif(metadata ->> 'recordId', '') is not null
  and resource_id = 'foundry-config/published/' || (metadata ->> 'recordId')
order by updated_at asc, resource_id asc
limit $7`,
    params: [
      DEFAULT_ORGANIZATION_ID,
      DEFAULT_SPACE_ID,
      DEFAULT_NAMESPACE,
      "platform.foundry-config.published-draft",
      "2024-08-07T00:00:00.000Z",
      [
        "marketplaceProduct",
        "marketplaceStore",
        "marketplaceRemoteStorePolicy",
        "marketplaceProductVersionPolicy",
        "marketplaceProductLifecyclePolicy",
        "marketplaceAutoUpgradePolicy"
      ],
      1001
    ]
  },
  {
    id: "pipeline-version-control-head-exact",
    label: "Pipeline version-control exact head lookup",
    purpose: "Resolve one tenant-scoped Pipeline version-control state revision without scanning resources",
    expectedIndexes: ["platform_pipeline_version_control_heads_pkey"],
    acceptedSmallTableFallbackIndexes: ["platform_pipeline_vc_heads_kernel_resource_idx"],
    acceptedSmallTableFallbackMaxPlanRows: 20,
    watchedRelations: ["platform_pipeline_version_control_heads"],
    sql: `select state_revision, default_branch, approval_required, proposal_template
from platform_pipeline_version_control_heads
where organization_id = $1 and space_id = $2 and namespace = $3
  and project_id = $4 and resource_id = $5
limit $6`,
    params: [
      DEFAULT_ORGANIZATION_ID,
      DEFAULT_SPACE_ID,
      DEFAULT_NAMESPACE,
      DEFAULT_PROJECT_ID,
      DEFAULT_RESOURCE_ID,
      1
    ]
  },
  {
    id: "pipeline-version-control-revisions-page",
    label: "Pipeline version-control revision page",
    purpose: "Read a bounded Pipeline revision page through the resource ordinal cursor",
    expectedIndexes: ["platform_pipeline_vc_revisions_page_idx"],
    watchedRelations: ["platform_pipeline_version_control_revisions"],
    sql: `select revision_id, revision_ordinal, branch_name, parent_revision_id,
       revision_kind, workspace_digest, created_at, created_by
from platform_pipeline_version_control_revisions
where organization_id = $1 and space_id = $2 and namespace = $3
  and project_id = $4 and resource_id = $5 and revision_ordinal < $6
order by revision_ordinal desc
limit $7`,
    params: [
      DEFAULT_ORGANIZATION_ID,
      DEFAULT_SPACE_ID,
      DEFAULT_NAMESPACE,
      DEFAULT_PROJECT_ID,
      DEFAULT_RESOURCE_ID,
      2147483647,
      101
    ]
  },
  {
    id: "pipeline-version-control-workspace-exact",
    label: "Pipeline version-control workspace digest lookup",
    purpose: "Resolve one content-addressed Pipeline workspace without scanning payload storage",
    expectedIndexes: ["platform_pipeline_version_control_workspaces_pkey"],
    watchedRelations: ["platform_pipeline_version_control_workspaces"],
    sql: `select workspace, logical_bytes
from platform_pipeline_version_control_workspaces
where organization_id = $1 and space_id = $2 and namespace = $3
  and workspace_digest = $4
limit $5`,
    params: [
      DEFAULT_ORGANIZATION_ID,
      DEFAULT_SPACE_ID,
      DEFAULT_NAMESPACE,
      "0000000000000000000000000000000000000000000000000000000000000000",
      1
    ]
  },
  {
    id: "project-resources-status-page",
    label: "Project resource status page",
    purpose: "List project resources by project, status, and updated cursor",
    expectedIndexes: ["platform_project_resource_search_project_status_idx"],
    watchedRelations: ["platform_project_resource_search_projection"],
    sql: `select payload
from platform_project_resource_read_model
where organization_id = $1 and space_id = $2 and namespace = $3
  and project_id = $4 and status = $5
order by updated_at desc, resource_id desc
limit $6`,
    params: [
      DEFAULT_ORGANIZATION_ID,
      DEFAULT_SPACE_ID,
      DEFAULT_NAMESPACE,
      DEFAULT_PROJECT_ID,
      DEFAULT_RESOURCE_STATUS,
      100
    ]
  },
  {
    id: "project-resources-type-status-page",
    label: "Project resource type/status page",
    purpose: "List project resources by project, resource type, status, and updated cursor",
    expectedIndexes: [
      "platform_project_resource_search_project_status_idx",
      "platform_project_resource_search_project_type_status_idx"
    ],
    probeExpectedIndexes: ["platform_project_resource_search_project_type_status_idx"],
    watchedRelations: ["platform_project_resource_search_projection"],
    sql: `select payload
from platform_project_resource_read_model
where organization_id = $1 and space_id = $2 and namespace = $3
  and project_id = $4 and resource_type = $5 and status = $6
order by updated_at desc, resource_id desc
limit $7`,
    params: [
      DEFAULT_ORGANIZATION_ID,
      DEFAULT_SPACE_ID,
      DEFAULT_NAMESPACE,
      DEFAULT_PROJECT_ID,
      DEFAULT_RESOURCE_TYPE,
      DEFAULT_RESOURCE_STATUS,
      100
    ]
  },
  {
    id: "project-resources-search",
    label: "Project resource scoped text search",
    purpose: "Search project resources through the trigram candidate GIN index before sorting",
    expectedIndexes: ["platform_project_resource_search_text_gin_idx"],
    expectedFunctions: ["platform_search_project_resource_candidates_like"],
    acceptedSmallTableFallbackIndexes: [
      "platform_project_resource_search_project_status_idx",
      "platform_project_resource_search_project_type_status_idx",
      "platform_project_resource_search_projection_pkey",
      "platform_project_resource_search_project_placement_idx"
    ],
    acceptedSmallTableFallbackMaxPlanRows: 20,
    disableIndexScan: true,
    watchedRelations: ["platform_project_resource_search_projection"],
    sql: `with tenant_context as materialized (
  select set_config('foundry.organization_id', $1::text, true),
         set_config('foundry.space_id', $2::text, true)
), matched_resources as materialized (
  select organization_id, space_id, namespace, project_id, status, kernel_resource_id, updated_at, resource_id
  from tenant_context
  cross join lateral platform_search_project_resource_candidates_like($3, $5)
)
select canonical.body as payload
from matched_resources matched
join platform_resources canonical
  on canonical.organization_id = matched.organization_id
 and canonical.space_id = matched.space_id
 and canonical.namespace = matched.namespace
 and canonical.resource_id = matched.kernel_resource_id
 and canonical.kind_id = 'platform.project-resource'
where matched.organization_id = $1 and matched.space_id = $2 and matched.namespace = $3
  and matched.project_id = $4
  and matched.status <> 'archived'
order by matched.updated_at desc, matched.resource_id desc
limit $6`,
    params: [
      DEFAULT_ORGANIZATION_ID,
      DEFAULT_SPACE_ID,
      DEFAULT_NAMESPACE,
      DEFAULT_PROJECT_ID,
      "%needle%",
      100
    ]
  },
  {
    id: "dataset-kernel-projection-head",
    label: "Dataset Kernel current projection head",
    purpose: "Resolve one tenant dataset head from bounded typed state without searching historical ledger JSON",
    expectedIndexes: ["platform_dataset_kernel_projection_heads_pkey"],
    watchedRelations: ["platform_dataset_kernel_projection_heads"],
    sql: `select transaction_seq, ledger_transaction_id, dataset, provider,
       dataset_transaction_id, row_event_count, projection_status, created_at, created_by
from platform_dataset_kernel_projection_heads
where organization_id = $1 and space_id = $2 and namespace = $3
  and dataset_id = $4
limit 1`,
    params: [
      DEFAULT_ORGANIZATION_ID,
      DEFAULT_SPACE_ID,
      DEFAULT_NAMESPACE,
      "object-index"
    ]
  },
  {
    id: "dataset-kernel-primitive-keyset-page",
    label: "Dataset Kernel primitive keyset page",
    purpose: "Keep the generic governed primitive fallback bounded without treating its standby index as unused",
    expectedIndexes: ["platform_dataset_kernel_primitives_updated_idx"],
    watchedRelations: ["platform_dataset_kernel_primitives"],
    sql: `select primitive_id, payload, created_at, updated_at
from platform_dataset_kernel_primitives
where organization_id = $1 and space_id = $2 and namespace = $3
  and primitive_type = $4
  and (updated_at < $5::timestamptz or (updated_at = $5::timestamptz and primitive_id < $6))
order by updated_at desc, primitive_id desc
limit $7`,
    params: [
      DEFAULT_ORGANIZATION_ID,
      DEFAULT_SPACE_ID,
      DEFAULT_NAMESPACE,
      "platform_storage_kernel.primitive.row_event",
      "9999-12-31T00:00:00.000Z",
      "zzzzzzzz",
      100
    ]
  },
  {
    id: "dataset-kernel-row-event-proof",
    label: "Dataset Kernel row-event proof",
    purpose: "Verify one governed transaction through RLS-safe proof identity columns without scanning the primitive store",
    expectedIndexes: ["platform_dataset_kernel_row_event_proof_idx"],
    acceptedSmallTableFallbackIndexes: ["platform_dataset_kernel_primitives_updated_idx"],
    acceptedSmallTableFallbackMaxPlanRows: 20,
    watchedRelations: ["platform_dataset_kernel_primitives"],
    sql: `select primitive_id, payload, updated_at
from platform_dataset_kernel_primitives
where organization_id = $1 and space_id = $2 and namespace = $3
  and primitive_type = 'platform_storage_kernel.primitive.row_event'
  and payload_dataset_id = $4
  and payload_transaction_id = $5
  and payload_source_provider = $6
order by updated_at desc, primitive_id desc
limit $7`,
    params: [
      DEFAULT_ORGANIZATION_ID,
      DEFAULT_SPACE_ID,
      DEFAULT_NAMESPACE,
      "query-plan-dataset",
      "query-plan-transaction",
      "ontology_projection",
      500
    ]
  },
  {
    id: "persistence-record-summary",
    label: "Persistence record summary",
    purpose: "Read tenant-scoped Dataset Kernel primitive counts without scanning the primitive store",
    expectedIndexes: ["platform_record_summary_pkey"],
    watchedRelations: ["platform_record_summary"],
    sql: `select namespace, area, record_type, records, latest_updated_at
from platform_record_summary
where organization_id = $1 and space_id = $2
order by namespace asc, area asc, record_type asc`,
    params: [
      DEFAULT_ORGANIZATION_ID,
      DEFAULT_SPACE_ID
    ]
  },
  {
    id: "persistence-event-summary",
    label: "Persistence event summary",
    purpose: "Read tenant-scoped generic event counts without scanning platform_events",
    expectedIndexes: ["platform_event_summary_pkey"],
    watchedRelations: ["platform_event_summary"],
    sql: `select namespace, area, event_type, events, latest_created_at
from platform_event_summary
where organization_id = $1 and space_id = $2
order by namespace asc, area asc, event_type asc`,
    params: [
      DEFAULT_ORGANIZATION_ID,
      DEFAULT_SPACE_ID
    ]
  },
  {
    id: "auth-users-directory",
    label: "Auth user directory",
    purpose: "Page organization users by a stable username/id cursor without relying only on RLS predicates",
    expectedIndexes: ["platform_auth_users_org_username_idx"],
    watchedRelations: ["platform_auth_users"],
    sql: `select user_id, username, status
from platform_auth_users
where organization_id = $1 and (username, user_id) > ($2, $3)
order by username asc, user_id asc
limit $4`,
    params: [
      DEFAULT_ORGANIZATION_ID,
      "",
      "",
      101
    ]
  },
  {
    id: "auth-session-users-batch",
    label: "Auth session user batch",
    purpose: "Resolve users for one bounded session page without scanning the organization user directory",
    expectedIndexes: ["platform_auth_users_organization_user_uidx"],
    acceptedSmallTableFallbackIndexes: [
      "platform_auth_users_realm_count_idx",
      "platform_auth_users_pkey"
    ],
    watchedRelations: ["platform_auth_users"],
    sql: `select user_id, username, status
from platform_auth_users
where organization_id = $1 and user_id = any($2::text[])`,
    params: [
      DEFAULT_ORGANIZATION_ID,
      [DEFAULT_USER_ID, "user-2"]
    ]
  },
  {
    id: "auth-users-realm-count",
    label: "Auth realm user count",
    purpose: "Count users for one identity source realm without scanning the organization user directory",
    expectedIndexes: ["platform_auth_users_realm_count_idx"],
    acceptedSmallTableFallbackIndexes: [
      "platform_auth_users_realm_idx",
      "platform_auth_users_organization_user_uidx"
    ],
    watchedRelations: ["platform_auth_users"],
    sql: `select count(*)::int as count
from platform_auth_users
where organization_id = $1 and realm_id = $2`,
    params: [
      DEFAULT_ORGANIZATION_ID,
      DEFAULT_AUTH_REALM_ID
    ]
  },
  {
    id: "auth-users-group-count",
    label: "Auth group membership user count",
    purpose: "Count users assigned to one group through the membership projection primary key",
    expectedIndexes: ["platform_auth_user_group_memberships_pkey"],
    acceptedSmallTableFallbackIndexes: ["platform_auth_user_group_memberships_user_idx"],
    watchedRelations: ["platform_auth_user_group_memberships"],
    sql: `select count(*)::int as count
from platform_auth_user_group_memberships
where organization_id = $1 and group_id = $2`,
    params: [
      DEFAULT_ORGANIZATION_ID,
      DEFAULT_GROUP_ID
    ]
  },
  {
    id: "auth-groups-directory",
    label: "Auth group directory",
    purpose: "Page organization groups by a stable name/id cursor without scanning all groups",
    expectedIndexes: ["platform_auth_groups_org_name_idx"],
    watchedRelations: ["platform_auth_groups"],
    sql: `select group_id, name, status
from platform_auth_groups
where organization_id = $1 and (name, group_id) > ($2, $3)
order by name asc, group_id asc
limit $4`,
    params: [
      DEFAULT_ORGANIZATION_ID,
      "",
      "",
      101
    ]
  },
  {
    id: "auth-groups-realm-count",
    label: "Auth realm group count",
    purpose: "Count groups for one identity source realm without scanning the organization group directory",
    expectedIndexes: ["platform_auth_groups_realm_count_idx"],
    acceptedSmallTableFallbackIndexes: [
      "platform_auth_groups_realm_idx",
      "platform_auth_groups_organization_group_uidx"
    ],
    watchedRelations: ["platform_auth_groups"],
    sql: `select count(*)::int as count
from platform_auth_groups
where organization_id = $1 and realm_id = $2`,
    params: [
      DEFAULT_ORGANIZATION_ID,
      DEFAULT_AUTH_REALM_ID
    ]
  },
  {
    id: "auth-service-accounts-directory",
    label: "Auth service account directory",
    purpose: "List tenant service accounts in deterministic name order without scanning organization-wide service accounts",
    expectedIndexes: ["platform_auth_service_accounts_org_space_name_idx"],
    watchedRelations: ["platform_auth_service_accounts"],
    sql: `select service_account_id, name, status
from platform_auth_service_accounts
where organization_id = $1 and default_space_id = $2
  and (name, service_account_id) > ($3, $4)
order by name asc, service_account_id asc
limit $5`,
    params: [
      DEFAULT_ORGANIZATION_ID,
      DEFAULT_SPACE_ID,
      "",
      "",
      101
    ]
  },
  {
    id: "auth-api-keys-service-account",
    label: "Auth API key service-account page",
    purpose: "Page complete service-account API-key audit history, including revoked keys, by tenant and service account",
    expectedIndexes: ["platform_auth_api_keys_service_account_idx"],
    watchedRelations: ["platform_auth_api_keys"],
    sql: `select api_key_id, service_account_id, status, created_at
from platform_auth_api_keys
where organization_id = $1 and space_id = $2 and service_account_id = $3
  and (created_at, api_key_id) < ($4::timestamptz, $5)
order by created_at desc, api_key_id desc
limit $6`,
    params: [
      DEFAULT_ORGANIZATION_ID,
      DEFAULT_SPACE_ID,
      DEFAULT_SERVICE_ACCOUNT_ID,
      "9999-12-31T23:59:59.999Z",
      "~",
      101
    ]
  },
  {
    id: "auth-api-keys-active-count",
    label: "Auth active API key count",
    purpose: "Count active tenant API keys through the active partial index",
    expectedIndexes: ["platform_auth_api_keys_active_idx"],
    watchedRelations: ["platform_auth_api_keys"],
    sql: `select count(*)::int as count
from platform_auth_api_keys
where organization_id = $1
  and space_id = $2
  and status = 'active'
  and (expires_at is null or expires_at > now())`,
    params: [
      DEFAULT_ORGANIZATION_ID,
      DEFAULT_SPACE_ID
    ]
  },
  {
    id: "auth-sessions-active-count",
    label: "Auth active session count",
    purpose: "Count active tenant sessions through the active partial index",
    expectedIndexes: ["platform_auth_sessions_org_space_active_idx"],
    acceptedSmallTableFallbackIndexes: [
      "platform_auth_sessions_org_space_issued_idx",
      "platform_auth_sessions_expiry_idx",
      "platform_auth_sessions_tenant_user_fk_idx"
    ],
    watchedRelations: ["platform_auth_sessions"],
    sql: `select count(*)::int as count
from platform_auth_sessions
where organization_id = $1
  and space_id = $2
  and revoked_at is null
  and expires_at > now()`,
    params: [
      DEFAULT_ORGANIZATION_ID,
      DEFAULT_SPACE_ID
    ]
  },
  {
    id: "auth-session-last-seen-throttled-update",
    label: "Auth session throttled last-seen update",
    purpose: "Coalesce high-frequency session activity writes through the exact session key and tenant fence",
    expectedIndexes: ["platform_auth_sessions_pkey"],
    acceptedSmallTableFallbackIndexes: ["platform_auth_sessions_tenant_user_fk_idx"],
    acceptedSmallTableFallbackMaxPlanRows: 20,
    watchedRelations: ["platform_auth_sessions"],
    sql: `update platform_auth_sessions
set last_seen_at = $2::timestamptz
where session_id = $1
  and organization_id = $3
  and space_id = $4
  and last_seen_at <= $2::timestamptz - ($5::double precision * interval '1 millisecond')`,
    params: [
      DEFAULT_SESSION_ID,
      "9999-12-31T23:59:59.999Z",
      DEFAULT_ORGANIZATION_ID,
      DEFAULT_SPACE_ID,
      60_000
    ]
  },
  {
    id: "auth-sessions-admin-page",
    label: "Auth session admin page",
    purpose: "List recent tenant sessions for identity access control without scanning all sessions",
    expectedIndexes: ["platform_auth_sessions_org_space_issued_idx"],
    watchedRelations: ["platform_auth_sessions"],
    sql: `select session_id, user_id, issued_at, expires_at, revoked_at
from platform_auth_sessions
where organization_id = $1 and space_id = $2
order by issued_at desc, session_id desc
limit $3`,
    params: [
      DEFAULT_ORGANIZATION_ID,
      DEFAULT_SPACE_ID,
      100
    ]
  },
  {
    id: "auth-sessions-user-page",
    label: "Auth session user page",
    purpose: "List recent sessions for one user without scanning tenant session history",
    expectedIndexes: ["platform_auth_sessions_org_space_user_idx"],
    acceptedSmallTableFallbackIndexes: ["platform_auth_sessions_org_space_issued_idx"],
    watchedRelations: ["platform_auth_sessions"],
    sql: `select session_id, user_id, issued_at, expires_at, revoked_at
from platform_auth_sessions
where organization_id = $1 and space_id = $2 and user_id = $3
order by issued_at desc, session_id desc
limit $4`,
    params: [
      DEFAULT_ORGANIZATION_ID,
      DEFAULT_SPACE_ID,
      DEFAULT_USER_ID,
      100
    ]
  },
  {
    id: "auth-events-recent-page",
    label: "Auth audit event recent page",
    purpose: "List recent tenant audit events without scanning all identity events",
    expectedIndexes: ["platform_auth_events_org_space_created_idx"],
    acceptedSmallTableFallbackIndexes: ["platform_auth_events_created_idx"],
    acceptedSmallTableFallbackMaxPlanRows: 100,
    watchedRelations: ["platform_auth_events"],
    sql: `select event_id, event_type, user_id, actor_user_id, created_at
from platform_auth_events
where organization_id = $1 and space_id = $2
  and (created_at, event_id) < ($3::timestamptz, $4)
order by created_at desc, event_id desc
limit $5`,
    params: [
      DEFAULT_ORGANIZATION_ID,
      DEFAULT_SPACE_ID,
      "9999-12-31T23:59:59.999Z",
      "9223372036854775807",
      100
    ]
  },
  {
    id: "auth-events-exact-summary",
    label: "Auth audit event exact summary",
    purpose: "Count the complete tenant audit ledger by event type without loading event payloads",
    expectedIndexes: ["platform_auth_events_type_idx"],
    acceptedSmallTableFallbackIndexes: ["platform_auth_events_actor_idx"],
    watchedRelations: ["platform_auth_events"],
    sql: `select event_type, count(*)::int as count
from platform_auth_events
where organization_id = $1 and space_id = $2
group by event_type`,
    params: [
      DEFAULT_ORGANIZATION_ID,
      DEFAULT_SPACE_ID
    ]
  },
  {
    id: "control-panel-approvals-recent-page",
    label: "Control Panel approval recent page",
    purpose: "List the approval directory by stable created-at/id cursor without scanning all approval payloads",
    expectedIndexes: ["platform_control_panel_approvals_created_idx"],
    watchedRelations: ["platform_control_panel_approvals"],
    sql: `select payload, created_at, approval_id
from platform_control_panel_approvals
where organization_id = $1 and space_id = $2 and namespace = $3
  and (created_at, approval_id) < ($4::timestamptz, $5)
order by created_at desc, approval_id desc
limit $6`,
    params: [
      DEFAULT_ORGANIZATION_ID,
      DEFAULT_SPACE_ID,
      DEFAULT_NAMESPACE,
      "9999-12-31T23:59:59.999Z",
      "approval_zzzzzzzz",
      100
    ]
  },
  {
    id: "control-panel-approvals-exact-summary",
    label: "Control Panel approval exact summary",
    purpose: "Count the complete approval directory by status without loading approval payloads",
    expectedIndexes: ["platform_control_panel_approvals_status_created_idx"],
    watchedRelations: ["platform_control_panel_approvals"],
    sql: `select status, count(*)::int as count
from platform_control_panel_approvals
where organization_id = $1 and space_id = $2 and namespace = $3
group by status`,
    params: [
      DEFAULT_ORGANIZATION_ID,
      DEFAULT_SPACE_ID,
      DEFAULT_NAMESPACE
    ]
  },
  {
    id: "foundry-config-published-action-types-project-page",
    label: "Foundry Config published action type project page",
    purpose: "Read published ActionType overlays for one target project through the shared resource body index",
    expectedIndexes: ["platform_resources_body_gin_idx"],
    acceptedSmallTableFallbackIndexes: ["platform_resources_kind_updated_idx", "platform_resources_pkey"],
    watchedRelations: ["platform_resources"],
    sql: `select metadata ->> 'recordId' as record_id, body
from platform_resources
where organization_id = $1 and space_id = $2 and namespace = $3
  and kind_id = $4
  and body @> $5::jsonb
  and ((metadata ->> 'publishedAt')::timestamptz > $6::timestamptz
    or ((metadata ->> 'publishedAt')::timestamptz = $6::timestamptz and metadata ->> 'draftId' > $7)
    or ((metadata ->> 'publishedAt')::timestamptz = $6::timestamptz and metadata ->> 'draftId' = $7 and metadata ->> 'publishedVersion' > $8)
    or ((metadata ->> 'publishedAt')::timestamptz = $6::timestamptz and metadata ->> 'draftId' = $7 and metadata ->> 'publishedVersion' = $8 and metadata ->> 'recordId' > $9))
order by (metadata ->> 'publishedAt')::timestamptz asc,
         metadata ->> 'draftId' asc,
         metadata ->> 'publishedVersion' asc,
         metadata ->> 'recordId' asc
limit $10`,
    params: [
      DEFAULT_ORGANIZATION_ID,
      DEFAULT_SPACE_ID,
      DEFAULT_NAMESPACE,
      "platform.foundry-config.published-draft",
      JSON.stringify({ kind: "action_type", projectId: DEFAULT_PROJECT_ID }),
      "2026-07-03T00:00:00.000Z",
      "action-before",
      "v1",
      "action-before-v1",
      100
    ]
  },
  {
    id: "code-repositories-project-list",
    label: "Code repository project list",
    purpose: "List active repositories for one project in display order without scanning the namespace repository catalog",
    expectedIndexes: ["platform_code_repositories_project_active_name_idx"],
    watchedRelations: ["platform_code_repositories"],
    sql: `select repo_id, project_id, resource_id, resource_type, name, status, updated_at
from platform_code_repositories
where organization_id = $1 and space_id = $2 and namespace = $3 and project_id = $4 and status <> 'archived'
order by name asc, repo_id asc
limit $5`,
    params: [
      DEFAULT_ORGANIZATION_ID,
      DEFAULT_SPACE_ID,
      DEFAULT_NAMESPACE,
      DEFAULT_PROJECT_ID,
      100
    ]
  },
  {
    id: "code-repositories-project-cursor-page",
    label: "Code repository project cursor page",
    purpose: "Read the next repository page for one project through the name/repoId keyset without scanning the namespace repository catalog",
    expectedIndexes: ["platform_code_repositories_project_active_name_idx"],
    watchedRelations: ["platform_code_repositories"],
    sql: `select repo_id, project_id, resource_id, resource_type, name, status, updated_at
from platform_code_repositories
where organization_id = $1 and space_id = $2 and namespace = $3 and project_id = $4 and status <> 'archived'
  and (name > $5 or (name = $5 and repo_id > $6))
order by name asc, repo_id asc
limit $7`,
    params: [
      DEFAULT_ORGANIZATION_ID,
      DEFAULT_SPACE_ID,
      DEFAULT_NAMESPACE,
      DEFAULT_PROJECT_ID,
      "Repo 0500",
      "repo-0500",
      100
    ]
  },
  {
    id: "code-repositories-project-include-archived-cursor-page",
    label: "Code repository project archived cursor page",
    purpose: "Read the next includeArchived repository page for one project through the name/repoId keyset without falling back to the namespace repository catalog",
    expectedIndexes: ["platform_code_repositories_project_name_idx"],
    watchedRelations: ["platform_code_repositories"],
    sql: `select repo_id, project_id, resource_id, resource_type, name, status, updated_at
from platform_code_repositories
where organization_id = $1 and space_id = $2 and namespace = $3 and project_id = $4
  and (name > $5 or (name = $5 and repo_id > $6))
order by name asc, repo_id asc
limit $7`,
    params: [
      DEFAULT_ORGANIZATION_ID,
      DEFAULT_SPACE_ID,
      DEFAULT_NAMESPACE,
      DEFAULT_PROJECT_ID,
      "Repo 0500",
      "repo-0500",
      100
    ]
  },
  {
    id: "code-files-tree-prefix",
    label: "Code file tree prefix",
    purpose: "Read repository file tree metadata by path prefix without loading file payload content",
    expectedIndexes: ["platform_code_files_active_path_idx"],
    acceptedSmallTableFallbackIndexes: ["platform_code_files_repo_path_idx"],
    watchedRelations: ["platform_code_files"],
    sql: `select repo_id, path, language, size_bytes, modified_at, deleted, deleted_at, deleted_by, updated_by
from platform_code_files
where organization_id = $1 and space_id = $2 and namespace = $3 and repo_id = $4
  and deleted = false
  and path like $5 escape '\\'
order by path asc
limit $6`,
    params: [
      DEFAULT_ORGANIZATION_ID,
      DEFAULT_SPACE_ID,
      DEFAULT_NAMESPACE,
      DEFAULT_CODE_REPO_ID,
      "transforms/%",
      100
    ]
  },
  {
    id: "code-files-search",
    label: "Code file metadata search",
    purpose: "Search repository files through a trigram search_text candidate index without reading payload content",
    expectedIndexes: ["platform_code_files_search_gin_idx"],
    acceptedSmallTableFallbackIndexes: [
      "platform_code_files_active_path_idx",
      "platform_code_files_pkey"
    ],
    acceptedSmallTableFallbackMaxPlanRows: 20,
    disableIndexScan: true,
    watchedRelations: ["platform_code_files"],
    sql: `with matched_files as materialized (
  select organization_id, space_id, namespace, repo_id, path, language, size_bytes,
         modified_at, deleted, deleted_at, deleted_by, updated_by
  from platform_code_files
  where organization_id = $1
    and space_id = $2
    and namespace = $3
    and repo_id = $4
    and deleted = false
    and search_text <> ''
    and search_text like $5 escape '\\'
)
select repo_id, path, language, size_bytes, modified_at, deleted, deleted_at, deleted_by, updated_by
from matched_files
where organization_id = $1 and space_id = $2 and namespace = $3 and repo_id = $4 and deleted = false
order by path asc
limit $6`,
    params: [
      DEFAULT_ORGANIZATION_ID,
      DEFAULT_SPACE_ID,
      DEFAULT_NAMESPACE,
      DEFAULT_CODE_REPO_ID,
      "%manual%",
      100
    ]
  },
  {
    id: "project-resource-files-page",
    label: "Project resource file metadata page",
    purpose: "List project resource file metadata by resource and created cursor",
    expectedIndexes: ["platform_project_resource_files_resource_created_idx"],
    watchedRelations: ["platform_project_resource_files"],
    sql: `select project_id, resource_id, file_id, file_name, mime_type, size_bytes, sha256, created_at, created_by
from platform_project_resource_files
where organization_id = $1 and space_id = $2 and namespace = $3
  and project_id = $4 and resource_id = $5
order by created_at asc, file_id asc
limit $6`,
    params: [
      DEFAULT_ORGANIZATION_ID,
      DEFAULT_SPACE_ID,
      DEFAULT_NAMESPACE,
      DEFAULT_PROJECT_ID,
      DEFAULT_RESOURCE_ID,
      100
    ]
  },
  {
    id: "project-resource-file-manifest-blob-ref",
    label: "Project resource file manifest blob reference lookup",
    purpose: "Find project-resource file manifest rows that reference one blob for lifecycle diagnostics",
    expectedIndexes: ["platform_prf_manifest_blob_ref_idx"],
    acceptedIndexPrefixes: ["platform_prf_manifest_"],
    watchedRelations: ["platform_project_resource_file_manifests"],
    sql: `select project_id, resource_id, transaction_id, file_id, blob_ref
from platform_project_resource_file_manifests
where organization_id = $1 and space_id = $2 and namespace = $3
  and blob_ref = $4
limit $5`,
    params: [
      DEFAULT_ORGANIZATION_ID,
      DEFAULT_SPACE_ID,
      DEFAULT_NAMESPACE,
      DEFAULT_BLOB_REF,
      100
    ]
  },
  {
    id: "project-resource-file-transactions-page",
    label: "Project resource file transaction history page",
    purpose: "List committed project-resource file transactions by resource and committed cursor",
    expectedIndexes: ["platform_prf_tx_resource_committed_idx"],
    acceptedIndexPrefixes: ["platform_prf_tx_"],
    watchedRelations: ["platform_project_resource_file_transactions"],
    sql: `select transaction_id, transaction_type, status, committed_at, created_by, file_count
from platform_project_resource_file_transactions
where organization_id = $1 and space_id = $2 and namespace = $3
  and project_id = $4 and resource_id = $5
  and status = 'committed'
order by committed_at desc, transaction_id desc
limit $6`,
    params: [
      DEFAULT_ORGANIZATION_ID,
      DEFAULT_SPACE_ID,
      DEFAULT_NAMESPACE,
      DEFAULT_PROJECT_ID,
      DEFAULT_RESOURCE_ID,
      100
    ]
  },
  {
    id: "project-resource-file-transaction-view",
    label: "Project resource file transaction-resolved view",
    purpose: "Resolve a manifest-backed file view at a committed transaction without scanning the active view",
    expectedIndexes: ["platform_prf_tx_resource_committed_idx", "platform_prf_manifest_tx_created_idx"],
    acceptedIndexPrefixes: ["platform_prf_tx_", "platform_prf_manifest_"],
    watchedRelations: [
      "platform_project_resource_file_transactions",
      "platform_project_resource_file_manifests"
    ],
    sql: `with target_transaction as (
  select committed_at, transaction_id
  from platform_project_resource_file_transactions
  where organization_id = $1
    and space_id = $2
    and namespace = $3
    and project_id = $4
    and resource_id = $5
    and transaction_id = $6
    and status = 'committed'
  order by committed_at desc, transaction_id desc
  limit 1
),
reset_transaction as (
  select tx.committed_at, tx.transaction_id
  from platform_project_resource_file_transactions tx
  cross join target_transaction target
  where tx.organization_id = $1
    and tx.space_id = $2
    and tx.namespace = $3
    and tx.project_id = $4
    and tx.resource_id = $5
    and tx.status = 'committed'
    and tx.transaction_type in ('SNAPSHOT', 'DELETE')
    and (tx.committed_at, tx.transaction_id) <= (target.committed_at, target.transaction_id)
  order by tx.committed_at desc, tx.transaction_id desc
  limit 1
),
resolved_files as (
  select distinct on (manifest.file_id)
         manifest.project_id, manifest.resource_id, manifest.file_id, manifest.file_name, manifest.mime_type,
         manifest.size_bytes, manifest.sha256, manifest.created_at, manifest.created_by
  from platform_project_resource_file_manifests manifest
  join platform_project_resource_file_transactions tx
    on tx.organization_id = manifest.organization_id
   and tx.space_id = manifest.space_id
   and tx.namespace = manifest.namespace
   and tx.project_id = manifest.project_id
   and tx.resource_id = manifest.resource_id
   and tx.transaction_id = manifest.transaction_id
   and tx.committed_at = manifest.transaction_committed_at
  cross join target_transaction target
  left join reset_transaction reset on true
  where manifest.organization_id = $1
    and manifest.space_id = $2
    and manifest.namespace = $3
    and manifest.project_id = $4
    and manifest.resource_id = $5
    and tx.status = 'committed'
    and (tx.committed_at, tx.transaction_id) <= (target.committed_at, target.transaction_id)
    and (
      reset.transaction_id is null
      or (tx.committed_at, tx.transaction_id) >= (reset.committed_at, reset.transaction_id)
    )
  order by manifest.file_id, tx.committed_at desc, tx.transaction_id desc, manifest.created_at desc
)
select project_id, resource_id, file_id, file_name, mime_type, size_bytes, sha256, created_at, created_by
from resolved_files
order by created_at asc, file_id asc
limit $7`,
    params: [
      DEFAULT_ORGANIZATION_ID,
      DEFAULT_SPACE_ID,
      DEFAULT_NAMESPACE,
      DEFAULT_PROJECT_ID,
      DEFAULT_RESOURCE_ID,
      DEFAULT_FILE_TRANSACTION_ID,
      100
    ]
  },
  {
    id: "project-resource-file-branch-view",
    label: "Project resource file branch-resolved view",
    purpose: "Resolve a branch fallback chain to one committed file transaction and read manifests without copying files",
    expectedIndexes: [
      "platform_project_resource_file_branches_pkey",
      "platform_prf_tx_resource_committed_idx",
      "platform_prf_manifest_tx_created_idx"
    ],
    acceptedIndexPrefixes: ["platform_prf_tx_", "platform_prf_manifest_"],
    watchedRelations: [
      "platform_project_resource_file_branches",
      "platform_project_resource_file_transactions",
      "platform_project_resource_file_manifests"
    ],
    sql: `with requested_branches as (
  select branch_name, branch_rank
  from unnest($6::text[]) with ordinality as requested(branch_name, branch_rank)
),
branch_pointer as (
  select requested.branch_name, requested.branch_rank, branch.transaction_id, branch.transaction_committed_at
  from requested_branches requested
  join platform_project_resource_file_branches branch
    on branch.organization_id = $1
   and branch.space_id = $2
   and branch.namespace = $3
   and branch.project_id = $4
   and branch.resource_id = $5
   and branch.branch_name = requested.branch_name
  where branch.transaction_id is not null
    and branch.transaction_committed_at is not null
  order by requested.branch_rank asc
  limit 1
),
target_transaction as (
  select tx.committed_at, tx.transaction_id, branch.branch_name as resolved_branch_name
  from platform_project_resource_file_transactions tx
  join branch_pointer branch
    on branch.transaction_id = tx.transaction_id
   and branch.transaction_committed_at = tx.committed_at
  where tx.organization_id = $1
    and tx.space_id = $2
    and tx.namespace = $3
    and tx.project_id = $4
    and tx.resource_id = $5
    and tx.status = 'committed'
  order by tx.committed_at desc, tx.transaction_id desc
  limit 1
),
reset_transaction as (
  select tx.committed_at, tx.transaction_id
  from platform_project_resource_file_transactions tx
  cross join target_transaction target
  where tx.organization_id = $1
    and tx.space_id = $2
    and tx.namespace = $3
    and tx.project_id = $4
    and tx.resource_id = $5
    and tx.status = 'committed'
    and tx.transaction_type in ('SNAPSHOT', 'DELETE')
    and (tx.committed_at, tx.transaction_id) <= (target.committed_at, target.transaction_id)
  order by tx.committed_at desc, tx.transaction_id desc
  limit 1
),
resolved_files as (
  select distinct on (manifest.file_id)
         manifest.project_id, manifest.resource_id, manifest.file_id, manifest.file_name, manifest.mime_type,
         manifest.size_bytes, manifest.sha256, manifest.created_at, manifest.created_by, target.resolved_branch_name
  from platform_project_resource_file_manifests manifest
  join platform_project_resource_file_transactions tx
    on tx.organization_id = manifest.organization_id
   and tx.space_id = manifest.space_id
   and tx.namespace = manifest.namespace
   and tx.project_id = manifest.project_id
   and tx.resource_id = manifest.resource_id
   and tx.transaction_id = manifest.transaction_id
   and tx.committed_at = manifest.transaction_committed_at
  cross join target_transaction target
  left join reset_transaction reset on true
  where manifest.organization_id = $1
    and manifest.space_id = $2
    and manifest.namespace = $3
    and manifest.project_id = $4
    and manifest.resource_id = $5
    and tx.status = 'committed'
    and (tx.committed_at, tx.transaction_id) <= (target.committed_at, target.transaction_id)
    and (
      reset.transaction_id is null
      or (tx.committed_at, tx.transaction_id) >= (reset.committed_at, reset.transaction_id)
    )
  order by manifest.file_id, tx.committed_at desc, tx.transaction_id desc, manifest.created_at desc
)
select project_id, resource_id, file_id, file_name, mime_type, size_bytes, sha256, created_at, created_by, resolved_branch_name
from resolved_files
order by created_at asc, file_id asc
limit $7`,
    params: [
      DEFAULT_ORGANIZATION_ID,
      DEFAULT_SPACE_ID,
      DEFAULT_NAMESPACE,
      DEFAULT_PROJECT_ID,
      DEFAULT_RESOURCE_ID,
      ["feature/missing", "feature/query-plan", "master"],
      100
    ]
  },
  {
    id: "materialization-jobs-queued-page",
    label: "Materialization queued job page",
    purpose: "List queued materialization jobs in worker priority order",
    expectedIndexes: ["platform_materialization_jobs_queue_idx"],
    watchedRelations: ["platform_materialization_jobs"],
    sql: `select job_id, materialization_id, kind, target_kind, priority, queued_at
from platform_materialization_jobs
where organization_id = $1 and space_id = $2 and namespace = $3
  and status = 'queued'
order by priority desc, queued_at asc, job_id asc
limit $4`,
    params: [
      DEFAULT_ORGANIZATION_ID,
      DEFAULT_SPACE_ID,
      DEFAULT_NAMESPACE,
      100
    ]
  },
  {
    id: "materialization-jobs-expired-lease",
    label: "Materialization expired running leases",
    purpose: "Find expired running materialization jobs for worker recovery",
    expectedIndexes: ["platform_materialization_jobs_lease_idx"],
    watchedRelations: ["platform_materialization_jobs"],
    sql: `select job_id, materialization_id, lease_until
from platform_materialization_jobs
where organization_id = $1 and space_id = $2 and namespace = $3
  and status = 'running'
  and lease_until <= $4::timestamptz
order by lease_until asc, job_id asc
limit $5`,
    params: [
      DEFAULT_ORGANIZATION_ID,
      DEFAULT_SPACE_ID,
      DEFAULT_NAMESPACE,
      "9999-12-31T00:00:00.000Z",
      100
    ]
  },
  {
    id: "materialization-jobs-project-status",
    label: "Materialization project status diagnostics",
    purpose: "List materialization jobs for one project and status by latest update",
    expectedIndexes: ["platform_materialization_jobs_project_updated_idx"],
    watchedRelations: ["platform_materialization_jobs"],
    sql: `select job_id, materialization_id, kind, status, updated_at
from platform_materialization_jobs
where organization_id = $1 and space_id = $2 and namespace = $3
  and project_id = $4
  and status = $5
order by updated_at desc, job_id desc
limit $6`,
    params: [
      DEFAULT_ORGANIZATION_ID,
      DEFAULT_SPACE_ID,
      DEFAULT_NAMESPACE,
      DEFAULT_PROJECT_ID,
      "queued",
      100
    ]
  },
  {
    id: "materialization-jobs-target",
    label: "Materialization target diagnostics",
    purpose: "List materialization jobs for one target identity by latest update",
    expectedIndexes: ["platform_materialization_jobs_target_idx"],
    watchedRelations: ["platform_materialization_jobs"],
    sql: `select job_id, materialization_id, kind, status, updated_at
from platform_materialization_jobs
where organization_id = $1 and space_id = $2 and namespace = $3
  and target_kind = $4
  and materialization_id = $5
order by updated_at desc, job_id desc
limit $6`,
    params: [
      DEFAULT_ORGANIZATION_ID,
      DEFAULT_SPACE_ID,
      DEFAULT_NAMESPACE,
      DEFAULT_TARGET_KIND,
      DEFAULT_MATERIALIZATION_ID,
      100
    ]
  },
  {
    id: "governed-write-outbox-claim",
    label: "Governed write outbox claim",
    purpose: "Select oldest eligible governed-write outbox rows while excluding live leases",
    expectedIndexes: ["platform_governed_write_outbox_claim_idx"],
    watchedRelations: ["platform_governed_write_execution_outbox"],
    sql: `select outbox_id, status, next_retry_at, lease_until
from platform_governed_write_execution_outbox
where organization_id = $1 and space_id = $2 and namespace = $3
  and status = any(array['waiting_executor', 'ready_for_retry']::text[])
  and (lease_until is null or lease_until <= $4::timestamptz)
  and (next_retry_at is null or next_retry_at <= $4::timestamptz)
order by coalesce(next_retry_at, created_at) asc, created_at asc, outbox_id asc
limit $5`,
    params: [
      DEFAULT_ORGANIZATION_ID,
      DEFAULT_SPACE_ID,
      DEFAULT_NAMESPACE,
      "2026-07-17T00:00:00.000Z",
      20
    ]
  },
  {
    id: "governed-task-claim-candidate",
    label: "Governed task claim candidate queue",
    purpose: "Select the oldest eligible governed-task run from queued or expired work",
    expectedIndexes: ["platform_governed_external_task_runs_task_queue_idx"],
    watchedRelations: ["platform_governed_external_task_runs"],
    sql: `select run_id, task_id, status, queued_at
from platform_governed_external_task_runs
where organization_id = $1 and space_id = $2 and namespace = $3
  and task_id = $4
  and status = any(array['queued', 'running']::text[])
  and (status = 'queued' or lease_until <= $5::timestamptz)
  and attempt < max_attempts
order by queued_at asc, run_id asc
limit $6`,
    params: [
      DEFAULT_ORGANIZATION_ID,
      DEFAULT_SPACE_ID,
      DEFAULT_NAMESPACE,
      "task.one",
      "2026-07-16T00:00:00.000Z",
      1
    ]
  },
  {
    id: "governed-task-active-capacity",
    label: "Governed task active lease capacity",
    purpose: "Count live leases for one task before granting another claim",
    expectedIndexes: ["platform_governed_external_task_runs_task_lease_idx"],
    acceptedSmallTableFallbackIndexes: ["platform_governed_external_task_runs_task_queue_idx"],
    acceptedSmallTableFallbackMaxPlanRows: 20,
    watchedRelations: ["platform_governed_external_task_runs"],
    sql: `select count(*)
from platform_governed_external_task_runs
where organization_id = $1 and space_id = $2 and namespace = $3
  and task_id = $4
  and status = 'running'
  and lease_until > $5::timestamptz`,
    params: [
      DEFAULT_ORGANIZATION_ID,
      DEFAULT_SPACE_ID,
      DEFAULT_NAMESPACE,
      "task.one",
      "2026-07-16T00:00:00.000Z"
    ]
  },
  {
    id: "governed-task-expired-leases",
    label: "Governed task exhausted lease recovery",
    purpose: "Find expired governed-task leases that exhausted retry capacity",
    expectedIndexes: ["platform_governed_external_task_runs_task_lease_idx"],
    acceptedSmallTableFallbackIndexes: [
      "platform_governed_external_task_runs_task_queue_idx",
      "platform_governed_external_task_runs_updated_idx"
    ],
    acceptedSmallTableFallbackMaxPlanRows: 20,
    watchedRelations: ["platform_governed_external_task_runs"],
    sql: `select run_id, task_id, lease_until
from platform_governed_external_task_runs
where organization_id = $1 and space_id = $2 and namespace = $3
  and task_id = any($4::text[])
  and status = 'running'
  and lease_until <= $5::timestamptz
  and attempt >= max_attempts
order by lease_until asc, run_id asc
limit $6`,
    params: [
      DEFAULT_ORGANIZATION_ID,
      DEFAULT_SPACE_ID,
      DEFAULT_NAMESPACE,
      ["task.one", "task.two"],
      "2026-07-16T00:00:00.000Z",
      100
    ]
  },
  {
    id: "global-search-latest-snapshot",
    label: "Global Search latest snapshot lookup",
    purpose: "Resolve the latest Global Search physical projection before reading documents",
    expectedIndexes: ["platform_global_search_snapshots_latest_idx"],
    watchedRelations: ["platform_global_search_snapshots"],
    sql: `select snapshot_id, generated_at, document_count
from platform_global_search_snapshots
where organization_id = $1 and space_id = $2 and namespace = $3
  and is_latest = true
limit $4`,
    params: [
      DEFAULT_ORGANIZATION_ID,
      DEFAULT_SPACE_ID,
      DEFAULT_NAMESPACE,
      1
    ]
  },
  {
    id: "global-search-documents-search",
    label: "Global Search document text search",
    purpose: "Search latest Global Search documents through the trigram candidate GIN index before ranking",
    expectedIndexes: ["platform_global_search_documents_search_gin_idx"],
    expectedFunctions: ["platform_search_global_document_candidates_like"],
    acceptedSmallTableFallbackIndexes: [
      "platform_global_search_documents_scope_idx",
      "platform_global_search_documents_pkey"
    ],
    acceptedSmallTableFallbackMaxPlanRows: 20,
    disableIndexScan: true,
    watchedRelations: ["platform_global_search_documents"],
    sql: `with tenant_context as materialized (
  select set_config('foundry.organization_id', $1::text, true),
         set_config('foundry.space_id', $2::text, true)
), matched_documents as materialized (
  select organization_id, space_id, namespace, snapshot_id, document_id, kind, title, score_base
  from tenant_context
  cross join lateral platform_search_global_document_candidates_like($3, $4, $5)
)
select document_id, kind, title, score_base
from matched_documents
where organization_id = $1 and space_id = $2 and namespace = $3
  and snapshot_id = $4
order by score_base desc, title asc, document_id asc
limit $6`,
    params: [
      DEFAULT_ORGANIZATION_ID,
      DEFAULT_SPACE_ID,
      DEFAULT_NAMESPACE,
      "query-plan-probe-snapshot",
      "%needle%",
      100
    ]
  },
  {
    id: "global-search-documents-scope-page",
    label: "Global Search scoped document page",
    purpose: "Read kind/project/resource scoped Global Search documents in stable ranking order",
    expectedIndexes: ["platform_global_search_documents_scope_idx"],
    acceptedSmallTableFallbackIndexes: ["platform_global_search_documents_pkey"],
    acceptedSmallTableFallbackMaxPlanRows: 20,
    watchedRelations: ["platform_global_search_documents"],
    sql: `select document_id, kind, title, score_base
from platform_global_search_documents
where organization_id = $1 and space_id = $2 and namespace = $3
  and snapshot_id = $4
  and kind = $5
  and (project_id is null or project_id = $6)
  and (resource_type is null or resource_type = $7)
order by score_base desc, title asc, document_id asc
limit $8`,
    params: [
      DEFAULT_ORGANIZATION_ID,
      DEFAULT_SPACE_ID,
      DEFAULT_NAMESPACE,
      "query-plan-probe-snapshot",
      "application",
      DEFAULT_PROJECT_ID,
      DEFAULT_RESOURCE_TYPE,
      100
    ]
  },
  {
    id: "data-connection-operations-project-history",
    label: "Data Connection operation history",
    purpose: "List Data Connection operation executions by project resource and finished cursor",
    expectedIndexes: [
      "platform_executions_project_resource_kind_finished_idx",
      "platform_executions_project_kind_finished_idx"
    ],
    acceptedSmallTableFallbackIndexes: ["platform_executions_kind_finished_idx"],
    watchedRelations: ["platform_executions"],
    sql: `select body
from platform_executions
where organization_id = $1 and space_id = $2 and namespace = $3
  and project_id = $4 and resource_id = $5 and kind_id = $6
  and metadata @> $7::jsonb
  and finished_at is not null
order by finished_at desc, execution_id desc
limit $8`,
    params: [
      DEFAULT_ORGANIZATION_ID,
      DEFAULT_SPACE_ID,
      DEFAULT_NAMESPACE,
      DEFAULT_PROJECT_ID,
      DEFAULT_RESOURCE_ID,
      "platform.data-connection.operation",
      JSON.stringify({ resourceType: DEFAULT_RESOURCE_TYPE }),
      100
    ]
  },
  {
    id: "data-connection-sync-runs-project-history",
    label: "Data Connection sync-run history",
    purpose: "List Data Connection sync-run executions by project resource and started cursor",
    expectedIndexes: [
      "platform_executions_project_resource_kind_started_idx",
      "platform_executions_project_kind_started_idx",
      "platform_executions_kind_started_idx"
    ],
    watchedRelations: ["platform_executions"],
    sql: `select body
from platform_executions
where organization_id = $1 and space_id = $2 and namespace = $3
  and project_id = $4 and resource_id = $5 and kind_id = $6
  and metadata @> $7::jsonb
order by started_at desc, execution_id desc
limit $8`,
    params: [
      DEFAULT_ORGANIZATION_ID,
      DEFAULT_SPACE_ID,
      DEFAULT_NAMESPACE,
      DEFAULT_PROJECT_ID,
      DEFAULT_RESOURCE_ID,
      "platform.data-connection.sync-run",
      JSON.stringify({ resourceType: DEFAULT_RESOURCE_TYPE }),
      100
    ]
  },
  {
    id: "data-connection-sync-snapshots-history",
    label: "Data Connection sync-snapshot bounded history",
    purpose: "List a bounded Data Connection sync-snapshot page without an exact count scan",
    expectedIndexes: ["platform_executions_kind_finished_idx"],
    watchedRelations: ["platform_executions"],
    sql: `select body, finished_at, execution_id
from platform_executions
where organization_id = $1 and space_id = $2 and namespace = $3
  and kind_id = $4 and finished_at is not null
order by finished_at desc, execution_id desc
limit $5`,
    params: [
      DEFAULT_ORGANIZATION_ID,
      DEFAULT_SPACE_ID,
      DEFAULT_NAMESPACE,
      "platform.data-connection.sync-snapshot",
      101
    ]
  },
  {
    id: "data-connection-sync-snapshots-project-history",
    label: "Data Connection sync-snapshot history",
    purpose: "List Data Connection sync-snapshot executions by project resource and finished cursor",
    expectedIndexes: [
      "platform_executions_project_resource_kind_finished_idx",
      "platform_executions_project_kind_finished_idx"
    ],
    acceptedSmallTableFallbackIndexes: ["platform_executions_kind_finished_idx"],
    watchedRelations: ["platform_executions"],
    sql: `select body
from platform_executions
where organization_id = $1 and space_id = $2 and namespace = $3
  and project_id = $4 and resource_id = $5 and kind_id = $6
  and metadata @> $7::jsonb
  and finished_at is not null
order by finished_at desc, execution_id desc
limit $8`,
    params: [
      DEFAULT_ORGANIZATION_ID,
      DEFAULT_SPACE_ID,
      DEFAULT_NAMESPACE,
      DEFAULT_PROJECT_ID,
      DEFAULT_RESOURCE_ID,
      "platform.data-connection.sync-snapshot",
      JSON.stringify({ resourceType: DEFAULT_RESOURCE_TYPE }),
      100
    ]
  },
  {
    id: "data-connection-source-mirror-runs-project-history",
    label: "Data Connection source mirror run history",
    purpose: "List source mirror run executions by project resource and started cursor",
    expectedIndexes: [
      "platform_executions_project_resource_kind_started_idx",
      "platform_executions_project_kind_started_idx",
      "platform_executions_kind_started_idx"
    ],
    watchedRelations: ["platform_executions"],
    sql: `select body
from platform_executions
where organization_id = $1 and space_id = $2 and namespace = $3
  and project_id = $4 and resource_id = $5 and kind_id = $6
  and metadata @> $7::jsonb
order by started_at desc, execution_id desc
limit $8`,
    params: [
      DEFAULT_ORGANIZATION_ID,
      DEFAULT_SPACE_ID,
      DEFAULT_NAMESPACE,
      DEFAULT_PROJECT_ID,
      DEFAULT_RESOURCE_ID,
      "platform.data-connection.source-mirror-run",
      JSON.stringify({ resourceType: DEFAULT_RESOURCE_TYPE }),
      100
    ]
  },
  {
    id: "data-connection-source-mirrors-source-status-mode-page",
    label: "Data Connection source mirror current state by source",
    purpose: "List current source mirrors by source, status, mode, and updated cursor",
    expectedIndexes: ["platform_dc_source_mirrors_source_status_mode_idx"],
    acceptedSmallTableFallbackIndexes: ["platform_data_connection_source_mirrors_source_updated_idx"],
    acceptedSmallTableFallbackMaxPlanRows: 20,
    watchedRelations: ["platform_data_connection_source_mirrors"],
    sql: `select payload
from platform_data_connection_source_mirrors
where organization_id = $1 and space_id = $2 and namespace = $3
  and source_id = $4 and status = $5 and mode = $6
order by updated_at desc, mirror_id asc
limit $7`,
    params: [
      DEFAULT_ORGANIZATION_ID,
      DEFAULT_SPACE_ID,
      DEFAULT_NAMESPACE,
      "source-1",
      "healthy",
      "incremental",
      100
    ]
  },
  {
    id: "data-connection-source-mirrors-target-schema-page",
    label: "Data Connection source mirror current state by target schema",
    purpose: "List current source mirrors by target dataset, object type, schema, and updated cursor",
    expectedIndexes: ["platform_dc_source_mirrors_target_schema_idx"],
    watchedRelations: ["platform_data_connection_source_mirrors"],
    sql: `select payload
from platform_data_connection_source_mirrors
where organization_id = $1 and space_id = $2 and namespace = $3
  and target_dataset_id = $4 and target_object_type_id = $5 and schema_digest = $6
order by updated_at desc, mirror_id asc
limit $7`,
    params: [
      DEFAULT_ORGANIZATION_ID,
      DEFAULT_SPACE_ID,
      DEFAULT_NAMESPACE,
      "dataset-1",
      "object-type-1",
      "schema-digest-1",
      100
    ]
  },
  {
    id: "data-connection-source-mirror-checkpoints-source-status-mode-due",
    label: "Data Connection source mirror checkpoint due page",
    purpose: "List worker-owned source mirror checkpoints by source, status, mode, and next-run cursor",
    expectedIndexes: ["platform_dcsmc_source_status_mode_next_idx"],
    acceptedSmallTableFallbackIndexes: ["platform_dcsmc_operational_state_idx"],
    watchedRelations: ["platform_data_connection_source_mirror_checkpoints"],
    sql: `select payload
from platform_data_connection_source_mirror_checkpoints
where organization_id = $1 and space_id = $2 and namespace = $3
  and source_id = $4 and status = $5 and mode = $6
order by next_run_at asc, checkpoint_id asc
limit $7`,
    params: [
      DEFAULT_ORGANIZATION_ID,
      DEFAULT_SPACE_ID,
      DEFAULT_NAMESPACE,
      "source-1",
      "ready",
      "incremental",
      100
    ]
  },
  {
    id: "data-connection-source-mirror-checkpoints-expired-lease",
    label: "Data Connection source mirror checkpoint expired lease",
    purpose: "Recover running mirror checkpoints whose worker lease has expired",
    expectedIndexes: ["platform_dcsmc_lease_expiry_idx"],
    watchedRelations: ["platform_data_connection_source_mirror_checkpoints"],
    sql: `select payload
from platform_data_connection_source_mirror_checkpoints
where organization_id = $1 and space_id = $2 and namespace = $3
  and status = $4 and lease_expires_at <= $5::timestamptz
order by lease_expires_at asc, checkpoint_id asc
limit $6`,
    params: [
      DEFAULT_ORGANIZATION_ID,
      DEFAULT_SPACE_ID,
      DEFAULT_NAMESPACE,
      "running",
      "9999-12-31T00:00:00.000Z",
      100
    ]
  },
  {
    id: "data-connection-mirror-schema-snapshots-source-change-history",
    label: "Data Connection mirror schema snapshot history by source",
    purpose: "List immutable mirror schema snapshots by source, change status, and recorded cursor",
    expectedIndexes: ["platform_dcmss_source_change_recorded_idx"],
    watchedRelations: ["platform_data_connection_mirror_schema_snapshots"],
    sql: `select payload
from platform_data_connection_mirror_schema_snapshots
where organization_id = $1 and space_id = $2 and namespace = $3
  and source_id = $4 and change_status = $5
order by recorded_at desc, snapshot_id desc
limit $6`,
    params: [
      DEFAULT_ORGANIZATION_ID,
      DEFAULT_SPACE_ID,
      DEFAULT_NAMESPACE,
      "source-1",
      "changed",
      100
    ]
  },
  {
    id: "data-connection-mirror-schema-snapshots-target-fingerprint-history",
    label: "Data Connection mirror schema snapshot target fingerprint history",
    purpose: "List immutable mirror schema snapshots by target dataset, object type, schema, and field fingerprint",
    expectedIndexes: ["platform_dcmss_target_fingerprint_idx"],
    watchedRelations: ["platform_data_connection_mirror_schema_snapshots"],
    sql: `select payload
from platform_data_connection_mirror_schema_snapshots
where organization_id = $1 and space_id = $2 and namespace = $3
  and target_dataset_id = $4 and target_object_type_id = $5 and schema_digest = $6
  and field_fingerprint = $7
order by recorded_at desc, snapshot_id desc
limit $8`,
    params: [
      DEFAULT_ORGANIZATION_ID,
      DEFAULT_SPACE_ID,
      DEFAULT_NAMESPACE,
      "dataset-1",
      "object-type-1",
      "schema-digest-1",
      "field-fingerprint-1",
      100
    ]
  },
  {
    id: "data-connection-writeback-terminal-retention-page",
    label: "Data Connection terminal writeback retention page",
    purpose: "Archive terminal writeback proposals through the tenant and age cursor without scanning active work",
    expectedIndexes: ["platform_dc_writeback_terminal_retention_idx"],
    watchedRelations: ["platform_data_connection_writeback_proposals"],
    sql: `select proposal_id
from platform_data_connection_writeback_proposals
where organization_id = $1 and space_id = $2 and namespace = $3
  and status in ('rejected', 'blocked', 'execution_recorded')
  and updated_at < $4::timestamptz
order by updated_at asc, proposal_id asc
limit $5`,
    params: [
      DEFAULT_ORGANIZATION_ID,
      DEFAULT_SPACE_ID,
      DEFAULT_NAMESPACE,
      "9999-12-31T00:00:00.000Z",
      100
    ]
  },
  {
    id: "data-connection-source-mirror-resolved-alert-retention-page",
    label: "Data Connection resolved source mirror alert retention page",
    purpose: "Archive resolved source mirror alerts through the tenant and resolution cursor while preserving active alerts",
    expectedIndexes: ["platform_dc_source_mirror_resolved_retention_idx"],
    watchedRelations: ["platform_data_connection_source_mirror_alerts"],
    sql: `select alert_id
from platform_data_connection_source_mirror_alerts
where organization_id = $1 and space_id = $2 and namespace = $3
  and status = 'resolved' and resolved_at is not null
  and resolved_at < $4::timestamptz
order by resolved_at asc, alert_id asc
limit $5`,
    params: [
      DEFAULT_ORGANIZATION_ID,
      DEFAULT_SPACE_ID,
      DEFAULT_NAMESPACE,
      "9999-12-31T00:00:00.000Z",
      100
    ]
  },
  {
    id: "data-connection-stream-resolved-alert-retention-page",
    label: "Data Connection resolved stream alert retention page",
    purpose: "Archive resolved stream alerts through the tenant and resolution cursor while preserving active alerts",
    expectedIndexes: ["platform_dc_stream_resolved_retention_idx"],
    watchedRelations: ["platform_data_connection_stream_alerts"],
    sql: `select alert_id
from platform_data_connection_stream_alerts
where organization_id = $1 and space_id = $2 and namespace = $3
  and status = 'resolved' and resolved_at is not null
  and resolved_at < $4::timestamptz
order by resolved_at asc, alert_id asc
limit $5`,
    params: [
      DEFAULT_ORGANIZATION_ID,
      DEFAULT_SPACE_ID,
      DEFAULT_NAMESPACE,
      "9999-12-31T00:00:00.000Z",
      100
    ]
  },
  {
    id: "data-connection-stale-source-access-retention-page",
    label: "Data Connection stale source access retention page",
    purpose: "Archive stale recently-viewed source state through a tenant and last-viewed cursor",
    expectedIndexes: ["platform_dc_source_access_retention_idx"],
    watchedRelations: ["platform_data_connection_source_accesses"],
    sql: `select project_id, actor, source_id
from platform_data_connection_source_accesses
where organization_id = $1 and space_id = $2 and namespace = $3
  and last_viewed_at < $4::timestamptz
order by last_viewed_at asc, project_id asc, actor asc, source_id asc
limit $5`,
    params: [
      DEFAULT_ORGANIZATION_ID,
      DEFAULT_SPACE_ID,
      DEFAULT_NAMESPACE,
      "9999-12-31T00:00:00.000Z",
      100
    ]
  },
  {
    id: "data-connection-source-mirror-runs-source-status-mode-history",
    label: "Data Connection source mirror run history by source",
    purpose: "List source mirror run executions by source, status, mode, and started cursor",
    expectedIndexes: ["platform_executions_metadata_gin_idx", "platform_executions_kind_started_idx"],
    probeExpectedIndexes: [
      "platform_executions_metadata_gin_idx",
      "platform_executions_kind_started_idx",
      "platform_executions_kind_updated_idx"
    ],
    watchedRelations: ["platform_executions"],
    sql: `select body
from platform_executions
where organization_id = $1 and space_id = $2 and namespace = $3
  and kind_id = $4 and status = $5 and metadata @> $6::jsonb
order by started_at desc, execution_id desc
limit $7`,
    params: [
      DEFAULT_ORGANIZATION_ID,
      DEFAULT_SPACE_ID,
      DEFAULT_NAMESPACE,
      "platform.data-connection.source-mirror-run",
      "completed",
      JSON.stringify({ sourceId: "source-1", mode: "incremental" }),
      100
    ]
  },
  {
    id: "data-connection-source-mirror-runs-target-schema-history",
    label: "Data Connection source mirror run history by target schema",
    purpose: "List source mirror run executions by target dataset, object type, schema, and started cursor",
    expectedIndexes: ["platform_executions_metadata_gin_idx", "platform_executions_kind_started_idx"],
    watchedRelations: ["platform_executions"],
    sql: `select body
from platform_executions
where organization_id = $1 and space_id = $2 and namespace = $3
  and kind_id = $4 and metadata @> $5::jsonb
order by started_at desc, execution_id desc
limit $6`,
    params: [
      DEFAULT_ORGANIZATION_ID,
      DEFAULT_SPACE_ID,
      DEFAULT_NAMESPACE,
      "platform.data-connection.source-mirror-run",
      JSON.stringify({
        targetDatasetId: "dataset-1",
        targetObjectTypeId: "object-type-1",
        schemaDigest: "schema-digest-1"
      }),
      100
    ]
  },
  {
    id: "data-connection-mirror-schema-reviews-project-status",
    label: "Data Connection mirror schema review queue",
    purpose: "List mirror schema reviews by project resource, status, and requested cursor",
    expectedIndexes: ["platform_dc_mirror_reviews_project_status_idx"],
    acceptedSmallTableFallbackIndexes: ["platform_dc_mirror_reviews_status_requested_idx"],
    watchedRelations: ["platform_data_connection_mirror_schema_reviews"],
    sql: `select payload
from platform_data_connection_mirror_schema_reviews
where organization_id = $1 and space_id = $2 and namespace = $3
  and project_id = $4 and resource_id = $5 and resource_type = $6
  and status = $7
order by requested_at desc, review_id desc
limit $8`,
    params: [
      DEFAULT_ORGANIZATION_ID,
      DEFAULT_SPACE_ID,
      DEFAULT_NAMESPACE,
      DEFAULT_PROJECT_ID,
      DEFAULT_RESOURCE_ID,
      DEFAULT_RESOURCE_TYPE,
      "pending",
      100
    ]
  },
  {
    id: "data-connection-mirror-schema-reviews-status-requested",
    label: "Data Connection mirror schema review pending health queue",
    purpose: "Summarize pending source mirror schema reviews by status and requested cursor",
    expectedIndexes: ["platform_dc_mirror_reviews_status_requested_idx"],
    watchedRelations: ["platform_data_connection_mirror_schema_reviews"],
    sql: `select review_id, status, change_status, requested_at, payload
from platform_data_connection_mirror_schema_reviews
where organization_id = $1 and space_id = $2 and namespace = $3
  and status = $4
order by requested_at desc, review_id desc
limit $5`,
    params: [
      DEFAULT_ORGANIZATION_ID,
      DEFAULT_SPACE_ID,
      DEFAULT_NAMESPACE,
      "pending",
      100
    ]
  },
  {
    id: "data-connection-mirror-schema-reviews-source-status",
    label: "Data Connection mirror schema review source health queue",
    purpose: "Summarize pending source mirror schema reviews by source instance and requested cursor",
    expectedIndexes: ["platform_dc_mirror_reviews_source_status_idx"],
    acceptedSmallTableFallbackIndexes: ["platform_dc_mirror_reviews_status_requested_idx"],
    watchedRelations: ["platform_data_connection_mirror_schema_reviews"],
    sql: `select review_id, status, change_status, requested_at, payload
from platform_data_connection_mirror_schema_reviews
where organization_id = $1 and space_id = $2 and namespace = $3
  and source_id = $4 and source_instance_id = $5 and status = $6
order by requested_at desc, review_id desc
limit $7`,
    params: [
      DEFAULT_ORGANIZATION_ID,
      DEFAULT_SPACE_ID,
      DEFAULT_NAMESPACE,
      "source-1",
      "source-instance-1",
      "pending",
      100
    ]
  },
  {
    id: "data-connection-mirror-generation-rows-project-page",
    label: "Data Connection mirrored dataset current rows",
    purpose: "List current mirrored dataset rows by project resource and updated cursor",
    expectedIndexes: ["platform_dc_mirror_generation_rows_project_updated_idx"],
    watchedRelations: ["platform_data_connection_mirror_generation_rows", "platform_data_connection_mirror_heads"],
    sql: `select rows.row_payload as payload
from platform_data_connection_mirror_generation_rows rows
join platform_data_connection_mirror_heads heads
  using (organization_id, space_id, namespace, mirror_id)
where rows.generation_id = heads.active_generation_id
  and rows.organization_id = $1 and rows.space_id = $2 and rows.namespace = $3
  and rows.project_id = $4 and rows.resource_id = $5 and rows.resource_type = $6
order by rows.updated_at desc, rows.row_id asc
limit $7`,
    params: [
      DEFAULT_ORGANIZATION_ID,
      DEFAULT_SPACE_ID,
      DEFAULT_NAMESPACE,
      DEFAULT_PROJECT_ID,
      DEFAULT_RESOURCE_ID,
      DEFAULT_RESOURCE_TYPE,
      100
    ]
  },
  {
    id: "data-connection-mirror-generation-rows-project-source-page",
    label: "Data Connection mirrored dataset Source Live rows",
    purpose: "List active current mirrored rows by project and source in updated cursor order",
    expectedIndexes: ["platform_dc_mirror_generation_rows_project_source_updated_idx"],
    watchedRelations: ["platform_data_connection_mirror_generation_rows", "platform_data_connection_mirror_heads"],
    sql: `select rows.row_payload as payload
from platform_data_connection_mirror_generation_rows rows
join platform_data_connection_mirror_heads heads
  using (organization_id, space_id, namespace, mirror_id)
where rows.generation_id = heads.active_generation_id
  and rows.organization_id = $1 and rows.space_id = $2 and rows.namespace = $3
  and rows.project_id = $4 and rows.source_id = $5
order by rows.updated_at desc, rows.row_id asc
limit $6`,
    params: [
      DEFAULT_ORGANIZATION_ID,
      DEFAULT_SPACE_ID,
      DEFAULT_NAMESPACE,
      DEFAULT_PROJECT_ID,
      "source-1",
      100
    ]
  },
  {
    id: "data-connection-mirror-generation-rows-source-key-page",
    label: "Data Connection mirrored dataset source-key rows",
    purpose: "List current mirrored dataset rows by upstream source primary key",
    expectedIndexes: ["platform_dc_mirror_generation_rows_source_key_idx"],
    watchedRelations: ["platform_data_connection_mirror_generation_rows", "platform_data_connection_mirror_heads"],
    sql: `select rows.row_payload as payload
from platform_data_connection_mirror_generation_rows rows
join platform_data_connection_mirror_heads heads
  using (organization_id, space_id, namespace, mirror_id)
where rows.generation_id = heads.active_generation_id
  and rows.organization_id = $1 and rows.space_id = $2 and rows.namespace = $3
  and rows.source_id = $4 and rows.source_primary_key = $5
order by rows.updated_at desc, rows.row_id asc
limit $6`,
    params: [
      DEFAULT_ORGANIZATION_ID,
      DEFAULT_SPACE_ID,
      DEFAULT_NAMESPACE,
      "source-1",
      "source/key/1",
      100
    ]
  },
  {
    id: "data-connection-mirror-generation-rows-dataset-object-active-page",
    label: "Data Connection mirrored dataset object rows",
    purpose: "List active current mirrored rows by target dataset and object type",
    expectedIndexes: ["platform_dc_mirror_generation_rows_dataset_object_updated_idx"],
    watchedRelations: ["platform_data_connection_mirror_generation_rows", "platform_data_connection_mirror_heads"],
    sql: `select rows.row_payload as payload
from platform_data_connection_mirror_generation_rows rows
join platform_data_connection_mirror_heads heads
  using (organization_id, space_id, namespace, mirror_id)
where rows.generation_id = heads.active_generation_id
  and rows.organization_id = $1 and rows.space_id = $2 and rows.namespace = $3
  and rows.target_dataset_id = $4 and rows.target_object_type_id = $5
order by rows.updated_at desc, rows.row_id asc
limit $6`,
    params: [
      DEFAULT_ORGANIZATION_ID,
      DEFAULT_SPACE_ID,
      DEFAULT_NAMESPACE,
      "dataset-1",
      "object-type-1",
      100
    ]
  },
  {
    id: "data-connection-mirror-generation-events-project-history",
    label: "Data Connection mirrored dataset row-event history",
    purpose: "List mirrored dataset row events by project resource and committed cursor",
    expectedIndexes: ["platform_dc_mirror_generation_events_project_idx"],
    watchedRelations: ["platform_data_connection_mirror_generation_events", "platform_data_connection_mirror_generations"],
    sql: `select events.event_payload as payload
from platform_data_connection_mirror_generation_events events
join platform_data_connection_mirror_generations generations
  using (organization_id, space_id, namespace, mirror_id, generation_id)
where generations.status in ('published', 'retired')
  and events.organization_id = $1 and events.space_id = $2 and events.namespace = $3
  and events.project_id = $4 and events.resource_id = $5 and events.resource_type = $6
order by events.committed_at desc, events.event_id desc
limit $7`,
    params: [
      DEFAULT_ORGANIZATION_ID,
      DEFAULT_SPACE_ID,
      DEFAULT_NAMESPACE,
      DEFAULT_PROJECT_ID,
      DEFAULT_RESOURCE_ID,
      DEFAULT_RESOURCE_TYPE,
      100
    ]
  },
  {
    id: "data-connection-mirror-generation-events-run-operation-history",
    label: "Data Connection mirrored dataset run operation history",
    purpose: "List mirrored dataset row events by mirror run and operation",
    expectedIndexes: ["platform_dc_mirror_generation_events_run_operation_idx"],
    watchedRelations: ["platform_data_connection_mirror_generation_events", "platform_data_connection_mirror_generations"],
    sql: `select events.event_payload as payload
from platform_data_connection_mirror_generation_events events
join platform_data_connection_mirror_generations generations
  using (organization_id, space_id, namespace, mirror_id, generation_id)
where generations.status in ('published', 'retired')
  and events.organization_id = $1 and events.space_id = $2 and events.namespace = $3
  and events.run_id = $4 and events.operation = $5
order by events.committed_at desc, events.event_id desc
limit $6`,
    params: [
      DEFAULT_ORGANIZATION_ID,
      DEFAULT_SPACE_ID,
      DEFAULT_NAMESPACE,
      "source-mirror-run-1",
      "upsert",
      100
    ]
  },
  {
    id: "agent-run-executions-agent-history",
    label: "Agent run history",
    purpose: "List Agent Studio execution heads by kind, agent correlation, and started cursor",
    expectedIndexes: ["platform_executions_correlation_started_idx"],
    acceptedSmallTableFallbackIndexes: ["platform_executions_kind_started_idx"],
    watchedRelations: ["platform_executions"],
    sql: `select body
from platform_executions
where organization_id = $1 and space_id = $2 and namespace = $3
  and kind_id = $4 and correlation_id = $5
order by started_at desc, execution_id desc
limit $6`,
    params: [
      DEFAULT_ORGANIZATION_ID,
      DEFAULT_SPACE_ID,
      DEFAULT_NAMESPACE,
      "platform.agent.run",
      DEFAULT_AGENT_ID,
      100
    ]
  },
  {
    id: "agent-harness-run-executions-agent-history",
    label: "Agent harness-run history",
    purpose: "List Agent Studio harness execution heads by kind, agent correlation, and started cursor",
    expectedIndexes: ["platform_executions_correlation_started_idx"],
    acceptedSmallTableFallbackIndexes: ["platform_executions_kind_started_idx"],
    watchedRelations: ["platform_executions"],
    sql: `select body
from platform_executions
where organization_id = $1 and space_id = $2 and namespace = $3
  and kind_id = $4 and correlation_id = $5
order by started_at desc, execution_id desc
limit $6`,
    params: [
      DEFAULT_ORGANIZATION_ID,
      DEFAULT_SPACE_ID,
      DEFAULT_NAMESPACE,
      "platform.agent.harness-run",
      DEFAULT_AGENT_ID,
      100
    ]
  },
  {
    id: "agent-job-terminal-history-agent",
    label: "Agent terminal job history",
    purpose: "List terminal Agent Studio jobs by agent and terminal cursor",
    expectedIndexes: ["platform_agent_job_terminal_history_agent_idx"],
    acceptedIndexPrefixes: ["platform_agent_job_term_p_"],
    watchedRelations: ["platform_agent_job_terminal_history"],
    sql: `select payload
from platform_agent_job_terminal_history
where organization_id = $1 and space_id = $2 and namespace = $3
  and agent_id = $4
order by terminal_at desc, job_id desc
limit $5`,
    params: [
      DEFAULT_ORGANIZATION_ID,
      DEFAULT_SPACE_ID,
      DEFAULT_NAMESPACE,
      DEFAULT_AGENT_ID,
      100
    ]
  },
  {
    id: "agent-dynamic-node-terminal-history-project",
    label: "Agent dynamic-node terminal evidence",
    purpose: "List terminal Agent runtime dynamic-node evidence by project resource",
    expectedIndexes: ["platform_agent_node_term_project_idx"],
    acceptedIndexPrefixes: ["platform_agent_node_term_p_"],
    watchedRelations: ["platform_agent_runtime_dynamic_node_terminal_history"],
    sql: `select queue_item_id, owner_job_id, agent_id, project_id, resource_id, resource_type,
       node_id, kind, status, reason, priority, queued_at, updated_at
from platform_agent_runtime_dynamic_node_terminal_history
where organization_id = $1 and space_id = $2 and namespace = $3
  and project_id = $4 and resource_id = $5 and resource_type = $6
order by terminal_at desc, queued_at desc, owner_job_id asc, node_id asc
limit $7`,
    params: [
      DEFAULT_ORGANIZATION_ID,
      DEFAULT_SPACE_ID,
      DEFAULT_NAMESPACE,
      DEFAULT_PROJECT_ID,
      DEFAULT_RESOURCE_ID,
      DEFAULT_RESOURCE_TYPE,
      100
    ]
  },
  {
    id: "notepad-ai-job-document-history",
    label: "Notepad AI document job history",
    purpose: "List Notepad AI jobs by governed project and document",
    expectedIndexes: ["platform_notepad_ai_jobs_document_history_idx"],
    watchedRelations: ["platform_notepad_ai_jobs"],
    sql: `select payload from platform_notepad_ai_jobs
where organization_id = $1 and space_id = $2 and namespace = $3
  and project_id = $4 and document_id = $5
order by updated_at desc, job_id desc limit $6`,
    params: [DEFAULT_ORGANIZATION_ID, DEFAULT_SPACE_ID, DEFAULT_NAMESPACE, DEFAULT_PROJECT_ID, "document-1", 100]
  },
  {
    id: "notepad-ai-job-claim",
    label: "Notepad AI job claim",
    purpose: "Claim the oldest queued or expired-running Notepad AI job",
    expectedIndexes: ["platform_notepad_ai_jobs_claim_idx"],
    watchedRelations: ["platform_notepad_ai_jobs"],
    sql: `select payload from platform_notepad_ai_jobs
where organization_id = $1 and space_id = $2 and namespace = $3
  and status in ('queued', 'running') and cancellation_requested_at is null
  and (status = 'queued' or lease_until <= $4::timestamptz)
order by requested_at asc, job_id asc limit 1`,
    params: [DEFAULT_ORGANIZATION_ID, DEFAULT_SPACE_ID, DEFAULT_NAMESPACE, "2026-07-17T00:00:00.000Z"]
  },
  {
    id: "notepad-ai-session-document-owner-history",
    label: "Notepad AI document session history",
    purpose: "List Notepad AI sessions by governed document and owner",
    expectedIndexes: ["platform_notepad_ai_sessions_document_owner_idx"],
    watchedRelations: ["platform_notepad_ai_sessions"],
    sql: `select payload from platform_notepad_ai_sessions
where organization_id = $1 and space_id = $2 and namespace = $3
  and project_id = $4 and document_id = $5 and created_by = $6
order by updated_at desc, session_id desc limit $7`,
    params: [DEFAULT_ORGANIZATION_ID, DEFAULT_SPACE_ID, DEFAULT_NAMESPACE, DEFAULT_PROJECT_ID, "document-1", "admin", 100]
  },
  {
    id: "notepad-ai-session-message-page",
    label: "Notepad AI ordered session messages",
    purpose: "Page Notepad AI session messages after a sequence fence",
    expectedIndexes: ["platform_notepad_ai_session_messages_pkey"],
    watchedRelations: ["platform_notepad_ai_session_messages"],
    sql: `select payload from platform_notepad_ai_session_messages
where organization_id = $1 and space_id = $2 and namespace = $3
  and session_id = $4 and sequence > $5
order by sequence asc limit $6`,
    params: [DEFAULT_ORGANIZATION_ID, DEFAULT_SPACE_ID, DEFAULT_NAMESPACE, "session-1", 0, 100]
  },
  {
    id: "notepad-ai-audit-document-history",
    label: "Notepad AI document audit history",
    purpose: "List immutable Notepad AI audit records by document and record type",
    expectedIndexes: ["platform_notepad_ai_audit_records_document_history_idx"],
    watchedRelations: ["platform_notepad_ai_audit_records"],
    sql: `select payload from platform_notepad_ai_audit_records
where organization_id = $1 and space_id = $2 and namespace = $3
  and record_type = $4 and project_id = $5 and document_id = $6
order by recorded_at desc, record_id desc limit $7`,
    params: [DEFAULT_ORGANIZATION_ID, DEFAULT_SPACE_ID, DEFAULT_NAMESPACE, "proposal", DEFAULT_PROJECT_ID, "document-1", 100]
  },
  {
    id: "simulation-run-cursors-scenario-history",
    label: "Simulation run history",
    purpose: "List canonical Simulation executions through the scenario cursor projection",
    expectedIndexes: ["platform_simulation_run_cursors_scenario_updated_idx"],
    watchedRelations: ["platform_simulation_run_cursors"],
    sql: `select execution.body
from platform_simulation_run_cursors cursor
join platform_executions execution
  on execution.organization_id = cursor.organization_id
 and execution.space_id = cursor.space_id
 and execution.namespace = cursor.namespace
 and execution.execution_id = cursor.execution_id
where cursor.organization_id = $1 and cursor.space_id = $2 and cursor.namespace = $3
  and cursor.scenario_id = $4 and execution.kind_id = 'platform.simulation.run'
order by cursor.updated_at desc, cursor.run_id desc
limit $5`,
    params: [
      DEFAULT_ORGANIZATION_ID,
      DEFAULT_SPACE_ID,
      DEFAULT_NAMESPACE,
      "scenario-1",
      100
    ]
  },
  {
    id: "code-build-executions-repository-history",
    label: "Code build repository history",
    purpose: "List Code build execution results by repository correlation and start time",
    expectedIndexes: ["platform_executions_correlation_started_idx"],
    acceptedSmallTableFallbackIndexes: ["platform_executions_kind_started_idx"],
    watchedRelations: ["platform_executions"],
    sql: `select body from platform_executions
where organization_id = $1 and space_id = $2 and namespace = $3
  and kind_id = $4 and correlation_id = $5
order by started_at desc, execution_id desc limit $6`,
    params: [DEFAULT_ORGANIZATION_ID, DEFAULT_SPACE_ID, DEFAULT_NAMESPACE, "platform.code.build", "repo-1", 100]
  },
  {
    id: "model-training-executions-project-history",
    label: "Model Studio training history",
    purpose: "List Model Studio training lifecycle heads by project and updated cursor",
    expectedIndexes: ["platform_executions_project_kind_updated_idx"],
    acceptedSmallTableFallbackIndexes: ["platform_executions_pkey"],
    watchedRelations: ["platform_executions"],
    sql: `select body from platform_executions
where organization_id = $1 and space_id = $2 and namespace = $3
  and project_id = $4 and kind_id = $5
order by updated_at desc, execution_id desc limit $6`,
    params: [DEFAULT_ORGANIZATION_ID, DEFAULT_SPACE_ID, DEFAULT_NAMESPACE, DEFAULT_PROJECT_ID, "platform.model-studio.training-job", 100]
  },
  {
    id: "ai-scenario-run-executions-project-history",
    label: "AI scenario run history",
    purpose: "List AI scenario execution results by project, kind, and started cursor",
    expectedIndexes: ["platform_executions_project_kind_started_idx"],
    acceptedSmallTableFallbackIndexes: ["platform_executions_kind_started_idx"],
    watchedRelations: ["platform_executions"],
    sql: `select body
from platform_executions
where organization_id = $1 and space_id = $2 and namespace = $3
  and project_id = $4 and kind_id = $5
order by started_at desc, execution_id desc
limit $6`,
    params: [
      DEFAULT_ORGANIZATION_ID,
      DEFAULT_SPACE_ID,
      DEFAULT_NAMESPACE,
      DEFAULT_PROJECT_ID,
      "platform.ai.scenario-run",
      100
    ]
  },
  {
    id: "logic-run-executions-project-history",
    label: "Logic run history",
    purpose: "List AIP Logic execution heads by project resource, kind, and started cursor",
    expectedIndexes: [
      "platform_executions_project_resource_kind_started_idx",
      "platform_executions_project_kind_started_idx",
      "platform_executions_kind_started_idx"
    ],
    watchedRelations: ["platform_executions"],
    sql: `select body
from platform_executions
where organization_id = $1 and space_id = $2 and namespace = $3
  and project_id = $4 and resource_id = $5 and kind_id = $6
order by started_at desc, execution_id desc
limit $7`,
    params: [
      DEFAULT_ORGANIZATION_ID,
      DEFAULT_SPACE_ID,
      DEFAULT_NAMESPACE,
      DEFAULT_PROJECT_ID,
      DEFAULT_RESOURCE_ID,
      "platform.logic.run",
      100
    ]
  },
  {
    id: "logic-eval-executions-project-history",
    label: "Logic eval-run history",
    purpose: "List AIP Logic evaluation execution heads by project resource, kind, and started cursor",
    expectedIndexes: [
      "platform_executions_project_resource_kind_started_idx",
      "platform_executions_project_kind_started_idx",
      "platform_executions_kind_started_idx"
    ],
    watchedRelations: ["platform_executions"],
    sql: `select body
from platform_executions
where organization_id = $1 and space_id = $2 and namespace = $3
  and project_id = $4 and resource_id = $5 and kind_id = $6
order by started_at desc, execution_id desc
limit $7`,
    params: [
      DEFAULT_ORGANIZATION_ID,
      DEFAULT_SPACE_ID,
      DEFAULT_NAMESPACE,
      DEFAULT_PROJECT_ID,
      DEFAULT_RESOURCE_ID,
      "platform.logic.eval-run",
      100
    ]
  },
  {
    id: "ontology-published-list",
    label: "Ontology published definition list",
    purpose: "List published ontology definitions in stable published order",
    expectedIndexes: ["platform_ontology_definitions_published_idx"],
    watchedRelations: ["platform_ontology_definitions"],
    sql: `select namespace, status, definition_type, definition_id, draft_id, source_kind, title,
       published_version, published_at, updated_at, project_id, resource_id, resource_type, resource_name, payload
from platform_ontology_definitions
where organization_id = $1 and space_id = $2 and namespace = $3 and status = 'published'
order by published_at, draft_id, published_version, definition_type, definition_id
limit $4`,
    params: [
      DEFAULT_ORGANIZATION_ID,
      DEFAULT_SPACE_ID,
      DEFAULT_NAMESPACE,
      2000
    ]
  },
  {
    id: "workflow-lineage-relationships-runtime",
    label: "Workflow Lineage runtime relationships",
    purpose: "List Workflow Lineage relationship states by runtime and updated cursor",
    expectedIndexes: ["platform_workflow_lineage_relationships_runtime_idx"],
    watchedRelations: ["platform_workflow_lineage_relationships"],
    sql: `select runtime_id, relationship_id, state, payload, updated_at, deleted_at, updated_by
from platform_workflow_lineage_relationships
where organization_id = $1 and space_id = $2 and namespace = $3 and runtime_id = $4
order by updated_at desc
limit $5`,
    params: [
      DEFAULT_ORGANIZATION_ID,
      DEFAULT_SPACE_ID,
      DEFAULT_NAMESPACE,
      DEFAULT_RUNTIME_ID,
      500
    ]
  },
  {
    id: "workflow-lineage-relationships-runtime-cursor-page",
    label: "Workflow Lineage runtime relationships cursor page",
    purpose: "List the next Workflow Lineage relationship-state page by runtime without scanning all overlay rows",
    expectedIndexes: ["platform_workflow_lineage_relationships_runtime_idx"],
    watchedRelations: ["platform_workflow_lineage_relationships"],
    sql: `select runtime_id, relationship_id, state, payload, updated_at, deleted_at, updated_by
from platform_workflow_lineage_relationships
where organization_id = $1 and space_id = $2 and namespace = $3 and runtime_id = $4
  and (updated_at < $5::timestamptz or (updated_at = $5::timestamptz and relationship_id < $6))
order by updated_at desc, relationship_id desc
limit $7`,
    params: [
      DEFAULT_ORGANIZATION_ID,
      DEFAULT_SPACE_ID,
      DEFAULT_NAMESPACE,
      DEFAULT_RUNTIME_ID,
      "2026-06-20T00:00:00.000Z",
      "relationship-0500",
      1001
    ]
  },
  {
    id: "workflow-lineage-removed-edges-runtime",
    label: "Workflow Lineage runtime removed edges",
    purpose: "List Workflow Lineage removed-edge states by runtime and updated cursor",
    expectedIndexes: ["platform_workflow_lineage_removed_edges_runtime_idx"],
    watchedRelations: ["platform_workflow_lineage_removed_edges"],
    sql: `select runtime_id, edge_id, state, payload, updated_at, updated_by
from platform_workflow_lineage_removed_edges
where organization_id = $1 and space_id = $2 and namespace = $3 and runtime_id = $4
order by updated_at desc
limit $5`,
    params: [
      DEFAULT_ORGANIZATION_ID,
      DEFAULT_SPACE_ID,
      DEFAULT_NAMESPACE,
      DEFAULT_RUNTIME_ID,
      500
    ]
  },
  {
    id: "workflow-lineage-removed-edges-runtime-cursor-page",
    label: "Workflow Lineage runtime removed edges cursor page",
    purpose: "List the next Workflow Lineage removed-edge page by runtime without scanning all overlay rows",
    expectedIndexes: ["platform_workflow_lineage_removed_edges_runtime_idx"],
    watchedRelations: ["platform_workflow_lineage_removed_edges"],
    sql: `select runtime_id, edge_id, state, payload, updated_at, updated_by
from platform_workflow_lineage_removed_edges
where organization_id = $1 and space_id = $2 and namespace = $3 and runtime_id = $4
  and (updated_at < $5::timestamptz or (updated_at = $5::timestamptz and edge_id < $6))
order by updated_at desc, edge_id desc
limit $7`,
    params: [
      DEFAULT_ORGANIZATION_ID,
      DEFAULT_SPACE_ID,
      DEFAULT_NAMESPACE,
      DEFAULT_RUNTIME_ID,
      "2026-06-20T00:00:00.000Z",
      "edge-0500",
      1001
    ]
  },
  {
    id: "workflow-lineage-relationship-tombstones-runtime",
    label: "Workflow Lineage relationship tombstone history",
    purpose: "List Workflow Lineage deleted relationship tombstones by runtime and tombstone cursor",
    expectedIndexes: ["platform_wlr_tombstones_runtime_idx"],
    acceptedIndexPrefixes: ["platform_wlr_tombstones_p_"],
    watchedRelations: ["platform_workflow_lineage_relationship_tombstones"],
    sql: `select runtime_id, relationship_id, payload, tombstoned_at, updated_at, updated_by
from platform_workflow_lineage_relationship_tombstones
where organization_id = $1 and space_id = $2 and namespace = $3 and runtime_id = $4
order by tombstoned_at desc, relationship_id desc
limit $5`,
    params: [
      DEFAULT_ORGANIZATION_ID,
      DEFAULT_SPACE_ID,
      DEFAULT_NAMESPACE,
      DEFAULT_RUNTIME_ID,
      500
    ]
  },
  {
    id: "workflow-lineage-removed-edge-tombstones-runtime",
    label: "Workflow Lineage removed-edge tombstone history",
    purpose: "List Workflow Lineage inactive removed-edge tombstones by runtime and tombstone cursor",
    expectedIndexes: ["platform_wlre_tombstones_runtime_idx"],
    acceptedIndexPrefixes: ["platform_wlre_tombstones_p_"],
    watchedRelations: ["platform_workflow_lineage_removed_edge_tombstones"],
    sql: `select runtime_id, edge_id, payload, tombstoned_at, updated_at, updated_by
from platform_workflow_lineage_removed_edge_tombstones
where organization_id = $1 and space_id = $2 and namespace = $3 and runtime_id = $4
order by tombstoned_at desc, edge_id desc
limit $5`,
    params: [
      DEFAULT_ORGANIZATION_ID,
      DEFAULT_SPACE_ID,
      DEFAULT_NAMESPACE,
      DEFAULT_RUNTIME_ID,
      500
    ]
  }
];

export const hotQueryPlanFilterCoverageRequirements = [
  {
    id: "tenant-scope-all-hot-checks",
    label: "Every hot query keeps tenant predicates",
    allChecks: true,
    requiredSqlFragments: ["organization_id = $1", "space_id = $2", "namespace = $3"]
  },
  {
    id: "search-candidate-materialization",
    label: "Text search materializes scoped trigram candidates before ordering",
    checkIds: [
      "object-index-search-text",
      "object-set-materialization-search",
      "project-resources-search",
      "global-search-documents-search",
      "code-files-search"
    ],
    requiredSqlFragments: ["with matched", "materialized", "search_text <> ''", "search_text like"],
    requiredIndexes: [
      "platform_indexed_objects_search_scope_gin_idx",
      "platform_project_resource_search_text_gin_idx",
      "platform_global_search_documents_search_gin_idx",
      "platform_code_files_search_gin_idx"
    ],
    requiredProperties: { disableIndexScan: true }
  },
  {
    id: "object-and-objectset-filter-shapes",
    label: "Object Index, object links, and ObjectSet filters stay covered",
    checkIds: [
      "object-index-type-page",
      "object-links-source-traversal",
      "object-links-target-traversal",
      "object-set-members-page",
      "object-set-members-object-lookup"
    ],
    requiredSqlFragments: ["object_type_id", "source_object_id", "target_object_id", "collection_kind", "object_set_id"],
    requiredIndexes: [
      "platform_indexed_objects_type_updated_idx",
      "platform_object_links_source_idx",
      "platform_object_links_target_idx",
      "platform_object_set_members_object_idx"
    ]
  },
  {
    id: "project-resource-filter-shapes",
    label: "Project and project-resource status/type/search filters stay covered",
    checkIds: [
      "projects-status-page",
      "project-resources-status-page",
      "project-resources-type-status-page",
      "project-resources-search"
    ],
    requiredSqlFragments: ["status", "project_id", "resource_type", "order by updated_at desc"],
    requiredIndexes: [
      "platform_projects_status_updated_idx",
      "platform_project_resource_search_project_status_idx",
      "platform_project_resource_search_project_type_status_idx",
      "platform_project_resource_search_text_gin_idx"
    ]
  },
  {
    id: "marketplace-installation-filter-shape",
    label: "Marketplace installation state and exact-id filters stay covered",
    checkIds: [
      "marketplace-installations-project-product-active-page",
      "marketplace-installation-exact-id"
    ],
    requiredSqlFragments: [
      "project_id",
      "product_id",
      "status = any",
      "installation_id",
      "installed_at",
      "order by installed_at desc"
    ],
    requiredIndexes: [
      "platform_marketplace_installations_project_product_idx",
      "platform_marketplace_installations_pkey"
    ]
  },
  {
    id: "marketplace-catalog-projection-filter-shape",
    label: "Marketplace catalog projection tenant and cursor filters stay covered",
    checkIds: ["marketplace-catalog-projection-page"],
    requiredSqlFragments: ["entry_kind", "entry_id", "order by entry_kind, entry_id"],
    requiredIndexes: ["platform_marketplace_catalog_projection_pkey"]
  },
  {
    id: "marketplace-publication-source-retention-filter-shape",
    label: "Marketplace publication source retention discovery stays bounded",
    checkIds: ["marketplace-publication-source-history-page"],
    requiredSqlFragments: ["kind_id", "updated_at", "resource_id", "body -> 'payload'"],
    requiredIndexes: ["platform_resources_kind_updated_idx"]
  },
  {
    id: "pipeline-version-control-storage-filter-shape",
    label: "Pipeline version-control exact and bounded history filters stay covered",
    checkIds: [
      "pipeline-version-control-head-exact",
      "pipeline-version-control-revisions-page",
      "pipeline-version-control-workspace-exact"
    ],
    requiredSqlFragments: [
      "project_id",
      "resource_id",
      "revision_ordinal",
      "workspace_digest",
      "order by revision_ordinal desc",
      "limit"
    ],
    requiredIndexes: [
      "platform_pipeline_version_control_heads_pkey",
      "platform_pipeline_vc_revisions_page_idx",
      "platform_pipeline_version_control_workspaces_pkey"
    ]
  },
  {
    id: "project-resource-file-versioned-views",
    label: "Project-resource file active, manifest, transaction, and branch views stay covered",
    checkIds: [
      "project-resource-files-page",
      "project-resource-file-manifest-blob-ref",
      "project-resource-file-transactions-page",
      "project-resource-file-transaction-view",
      "project-resource-file-branch-view"
    ],
    requiredSqlFragments: [
      "blob_ref",
      "status = 'committed'",
      "transaction_type in ('SNAPSHOT', 'DELETE')",
      "distinct on (manifest.file_id)",
      "requested_branches",
      "branch_pointer"
    ],
    requiredIndexes: [
      "platform_project_resource_files_resource_created_idx",
      "platform_prf_manifest_blob_ref_idx",
      "platform_prf_tx_resource_committed_idx",
      "platform_prf_manifest_tx_created_idx",
      "platform_project_resource_file_branches_pkey"
    ]
  },
  {
    id: "materialization-queue-filter-shapes",
    label: "Materialization queue, lease, project status, and target filters stay covered",
    checkIds: [
      "materialization-jobs-queued-page",
      "materialization-jobs-expired-lease",
      "materialization-jobs-project-status",
      "materialization-jobs-target"
    ],
    requiredSqlFragments: ["status = 'queued'", "status = 'running'", "lease_until", "project_id", "target_kind", "materialization_id"],
    requiredIndexes: [
      "platform_materialization_jobs_queue_idx",
      "platform_materialization_jobs_lease_idx",
      "platform_materialization_jobs_project_updated_idx",
      "platform_materialization_jobs_target_idx"
    ]
  },
  {
    id: "governed-write-outbox-claim-filter-shape",
    label: "Governed write outbox claim, lease recovery, and retry eligibility stay covered",
    checkIds: ["governed-write-outbox-claim"],
    requiredSqlFragments: [
      "waiting_executor",
      "ready_for_retry",
      "lease_until is null",
      "next_retry_at is null",
      "coalesce(next_retry_at, created_at)"
    ],
    requiredIndexes: ["platform_governed_write_outbox_claim_idx"]
  },
  {
    id: "governed-task-claim-filter-shapes",
    label: "Governed task queue, capacity, and expired-lease filters stay covered",
    checkIds: [
      "governed-task-claim-candidate",
      "governed-task-active-capacity",
      "governed-task-expired-leases"
    ],
    requiredSqlFragments: [
      "task_id",
      "status = any(array['queued', 'running']::text[])",
      "lease_until >",
      "lease_until <=",
      "attempt < max_attempts",
      "attempt >= max_attempts"
    ],
    requiredIndexes: [
      "platform_governed_external_task_runs_task_queue_idx",
      "platform_governed_external_task_runs_task_lease_idx"
    ]
  },
  {
    id: "global-search-filter-shapes",
    label: "Global Search latest snapshot, text search, and scoped document filters stay covered",
    checkIds: [
      "global-search-latest-snapshot",
      "global-search-documents-search",
      "global-search-documents-scope-page"
    ],
    requiredSqlFragments: ["is_latest = true", "snapshot_id", "kind = $5", "project_id", "resource_type"],
    requiredIndexes: [
      "platform_global_search_snapshots_latest_idx",
      "platform_global_search_documents_search_gin_idx",
      "platform_global_search_documents_scope_idx"
    ]
  },
  {
    id: "data-connection-history-filter-shapes",
    label: "Data Connection operation, sync, mirror, and mirrored-row filters stay covered",
    checkIds: [
      "data-connection-operations-project-history",
      "data-connection-sync-runs-project-history",
      "data-connection-sync-snapshots-history",
      "data-connection-sync-snapshots-project-history",
      "data-connection-source-mirror-runs-project-history",
      "data-connection-source-mirrors-source-status-mode-page",
      "data-connection-source-mirrors-target-schema-page",
      "data-connection-source-mirror-checkpoints-source-status-mode-due",
      "data-connection-source-mirror-checkpoints-expired-lease",
      "data-connection-mirror-schema-snapshots-source-change-history",
      "data-connection-mirror-schema-snapshots-target-fingerprint-history",
      "data-connection-source-mirror-runs-source-status-mode-history",
      "data-connection-source-mirror-runs-target-schema-history",
      "data-connection-mirror-schema-reviews-project-status",
      "data-connection-mirror-schema-reviews-status-requested",
      "data-connection-mirror-schema-reviews-source-status",
      "data-connection-mirror-generation-rows-project-page",
      "data-connection-mirror-generation-rows-project-source-page",
      "data-connection-mirror-generation-rows-source-key-page",
      "data-connection-mirror-generation-rows-dataset-object-active-page",
      "data-connection-mirror-generation-events-project-history",
      "data-connection-mirror-generation-events-run-operation-history"
    ],
    requiredSqlFragments: [
      "project_id",
      "resource_id",
      "kind_id",
      "metadata @>",
      "resource_type",
      "source_id",
      "status = $",
      "mode = $",
      "change_status",
      "field_fingerprint",
      "lease_expires_at",
      "order by next_run_at asc",
      "order by recorded_at desc",
      "source_primary_key",
      "target_dataset_id",
      "target_object_type_id",
      "schema_digest",
      "run_id",
      "operation",
      "order by finished_at desc",
      "order by started_at desc",
      "order by requested_at desc",
      "updated_at desc",
      "committed_at desc"
    ],
    requiredIndexes: [
      "platform_executions_kind_finished_idx",
      "platform_executions_project_resource_kind_finished_idx",
      "platform_executions_project_resource_kind_started_idx",
      "platform_executions_metadata_gin_idx",
      "platform_executions_kind_started_idx",
      "platform_dc_source_mirrors_source_status_mode_idx",
      "platform_dc_source_mirrors_target_schema_idx",
      "platform_dcsmc_source_status_mode_next_idx",
      "platform_dcsmc_lease_expiry_idx",
      "platform_dcmss_source_change_recorded_idx",
      "platform_dcmss_target_fingerprint_idx",
      "platform_dc_mirror_reviews_project_status_idx",
      "platform_dc_mirror_reviews_status_requested_idx",
      "platform_dc_mirror_reviews_source_status_idx",
      "platform_dc_mirror_generation_rows_project_updated_idx",
      "platform_dc_mirror_generation_rows_project_source_updated_idx",
      "platform_dc_mirror_generation_rows_source_key_idx",
      "platform_dc_mirror_generation_rows_dataset_object_updated_idx",
      "platform_dc_mirror_generation_events_project_idx",
      "platform_dc_mirror_generation_events_run_operation_idx"
    ]
  },
  {
    id: "agent-history-filter-shapes",
    label: "Agent run, harness, terminal job, and dynamic-node terminal filters stay covered",
    checkIds: [
      "agent-run-executions-agent-history",
      "agent-harness-run-executions-agent-history",
      "agent-job-terminal-history-agent",
      "agent-dynamic-node-terminal-history-project"
    ],
    requiredSqlFragments: ["correlation_id", "kind_id", "project_id", "resource_id", "resource_type", "terminal_at"],
    requiredIndexes: [
      "platform_executions_correlation_started_idx",
      "platform_agent_job_terminal_history_agent_idx",
      "platform_agent_node_term_project_idx"
    ]
  },
  {
    id: "notepad-ai-dedicated-storage-filter-shapes",
    label: "Notepad AI queue, conversation, and audit reads stay on dedicated indexes",
    checkIds: [
      "notepad-ai-job-document-history",
      "notepad-ai-job-claim",
      "notepad-ai-session-document-owner-history",
      "notepad-ai-session-message-page",
      "notepad-ai-audit-document-history"
    ],
    requiredSqlFragments: ["project_id", "document_id", "session_id", "sequence", "record_type"],
    requiredIndexes: [
      "platform_notepad_ai_jobs_document_history_idx",
      "platform_notepad_ai_jobs_claim_idx",
      "platform_notepad_ai_sessions_document_owner_idx",
      "platform_notepad_ai_session_messages_pkey",
      "platform_notepad_ai_audit_records_document_history_idx"
    ]
  },
  {
    id: "simulation-run-history-filter-shape",
    label: "Simulation canonical run history stays cursor-projected and indexed",
    checkIds: ["simulation-run-cursors-scenario-history"],
    requiredSqlFragments: [
      "platform_simulation_run_cursors",
      "platform_executions",
      "platform.simulation.run",
      "order by cursor.updated_at desc"
    ],
    requiredIndexes: ["platform_simulation_run_cursors_scenario_updated_idx"]
  },
  {
    id: "code-and-model-execution-history-filter-shapes",
    label: "Code builds and Model Studio training stay on indexed shared execution history",
    checkIds: ["code-build-executions-repository-history", "model-training-executions-project-history"],
    requiredSqlFragments: ["kind_id", "platform_executions"],
    requiredIndexes: ["platform_executions_correlation_started_idx", "platform_executions_project_kind_updated_idx"]
  },
  {
    id: "ai-scenario-history-filter-shape",
    label: "AI scenario run history stays on the shared execution kernel",
    checkIds: ["ai-scenario-run-executions-project-history"],
    requiredSqlFragments: ["project_id", "kind_id", "order by started_at desc"],
    requiredIndexes: ["platform_executions_project_kind_started_idx"]
  },
  {
    id: "logic-history-filter-shapes",
    label: "AIP Logic run and eval-run project/resource filters stay covered",
    checkIds: ["logic-run-executions-project-history", "logic-eval-executions-project-history"],
    requiredSqlFragments: ["project_id", "resource_id", "kind_id", "order by started_at desc"],
    requiredIndexes: [
      "platform_executions_project_resource_kind_started_idx"
    ]
  },
  {
    id: "ontology-published-filter-shape",
    label: "Ontology published-list filters stay covered",
    checkIds: ["ontology-published-list"],
    requiredSqlFragments: ["status = 'published'", "order by published_at"],
    requiredIndexes: ["platform_ontology_definitions_published_idx"]
  },
  {
    id: "workflow-lineage-runtime-filter-shapes",
    label: "Workflow Lineage current runtime filters stay covered",
    checkIds: [
      "workflow-lineage-relationships-runtime",
      "workflow-lineage-relationships-runtime-cursor-page",
      "workflow-lineage-removed-edges-runtime",
      "workflow-lineage-removed-edges-runtime-cursor-page"
    ],
    requiredSqlFragments: ["runtime_id = $4", "updated_at < $5::timestamptz", "order by updated_at desc"],
    requiredIndexes: [
      "platform_workflow_lineage_relationships_runtime_idx",
      "platform_workflow_lineage_removed_edges_runtime_idx"
    ]
  },
  {
    id: "workflow-lineage-tombstone-filter-shapes",
    label: "Workflow Lineage tombstone runtime filters stay covered",
    checkIds: [
      "workflow-lineage-relationship-tombstones-runtime",
      "workflow-lineage-removed-edge-tombstones-runtime"
    ],
    requiredSqlFragments: ["runtime_id = $4", "order by tombstoned_at desc"],
    requiredIndexes: [
      "platform_wlr_tombstones_runtime_idx",
      "platform_wlre_tombstones_runtime_idx"
    ]
  }
];

function printHelp() {
  console.log([
    "Foundry PostgreSQL hot query plan check",
    "",
    "Usage:",
    "  npm run db:query-plans:status",
    "  npm run db:query-plans:status -- --strict",
    "  npm run db:query-plans:status -- --allow-seqscan",
    "  npm run db:query-plans:coverage",
    "  npm run db:query-plans:production-review",
    "  npm run db:query-plans:production-review -- --strict --require-production-sized-queries 1",
    "  npm run db:query-plans:status:help",
    "  npm run db:query-plans:status:test",
    "",
    "Behavior:",
    "  Runs read-only EXPLAIN (FORMAT JSON) diagnostics for hot project, project-resource, project-file, Data Connection, Object Index, Ontology, Workflow Lineage, and ObjectSet member queries.",
    "  Sets enable_seqscan = off and enable_sort = off by default so the check proves the intended index path is available even on small local tables.",
    "  Reports expected index usage, accepted partition-child index usage, sequential scans on watched relations, plan node types, and total estimated cost.",
    "  Use --coverage to verify the hot query-plan inventory covers required read-filter families without touching PostgreSQL.",
    "  Use --production-review to combine the same hot query inventory with current table/index statistics for production-data index review.",
    "  Use --production-min-rows to tune when a table is treated as production-sized, and --require-production-sized-queries to fail strict production review when the target database has too little representative data.",
    "  Does not execute ANALYZE, mutate data, modify schema, or run application writes.",
    "  Without --strict, attention findings are reported as JSON but do not fail the command.",
    "",
    "Exit codes:",
    "  0  Diagnostics completed. With --strict, every hot query plan used an expected index and no watched sequential scan.",
    "  1  With --strict, one or more hot query plans need attention.",
    "",
    "Requires FOUNDRY_DATABASE_URL or DATABASE_URL."
  ].join("\n"));
}

async function loadDotEnv(path) {
  try {
    const raw = await readFile(path, "utf8");
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const index = trimmed.indexOf("=");
      if (index <= 0) continue;
      const key = trimmed.slice(0, index).trim();
      const value = trimmed.slice(index + 1).trim();
      if (!process.env[key]) {
        process.env[key] = value;
      }
    }
  } catch {
    return;
  }
}

function normalizeCoverageText(value) {
  return String(value ?? "").replace(/\s+/g, " ").trim().toLowerCase();
}

function selectedCoverageChecks(requirement, checksById, checks) {
  if (requirement.allChecks) return checks;
  return (requirement.checkIds ?? [])
    .map((id) => checksById.get(id))
    .filter(Boolean);
}

export function summarizeHotQueryPlanFilterCoverage(
  checks = hotQueryPlanChecks,
  requirements = hotQueryPlanFilterCoverageRequirements
) {
  const checksById = new Map(checks.map((check) => [check.id, check]));
  const results = requirements.map((requirement) => {
    const requirementCheckIds = requirement.allChecks
      ? checks.map((check) => check.id)
      : requirement.checkIds ?? [];
    const presentChecks = selectedCoverageChecks(requirement, checksById, checks);
    const combinedSql = normalizeCoverageText(presentChecks.map((check) => check.sql).join("\n"));
    const combinedIndexes = new Set(presentChecks.flatMap((check) => check.expectedIndexes ?? []));
    const missingChecks = requirementCheckIds.filter((id) => !checksById.has(id));
    const missingSqlFragments = (requirement.requiredSqlFragments ?? [])
      .filter((fragment) => !combinedSql.includes(normalizeCoverageText(fragment)));
    const missingIndexes = (requirement.requiredIndexes ?? [])
      .filter((indexName) => !combinedIndexes.has(indexName));
    const propertyMismatches = [];
    for (const [name, expected] of Object.entries(requirement.requiredProperties ?? {})) {
      for (const check of presentChecks) {
        if (check[name] !== expected) {
          propertyMismatches.push({ checkId: check.id, property: name, expected, actual: check[name] });
        }
      }
    }
    const status = missingChecks.length || missingSqlFragments.length || missingIndexes.length || propertyMismatches.length
      ? "attention"
      : "ok";
    return {
      id: requirement.id,
      label: requirement.label,
      status,
      checkIds: requirementCheckIds,
      missingChecks,
      missingSqlFragments,
      missingIndexes,
      propertyMismatches
    };
  });
  const attention = results.filter((result) => result.status !== "ok");
  return {
    status: attention.length ? "attention" : "ok",
    summary: {
      status: attention.length ? "attention" : "ok",
      totalRequirements: results.length,
      coveredRequirements: results.length - attention.length,
      attentionRequirements: attention.length,
      totalChecks: checks.length
    },
    requirements: results
  };
}

export function collectPlanNodes(plan) {
  if (!plan || typeof plan !== "object") return [];
  return [
    plan,
    ...(Array.isArray(plan.Plans)
      ? plan.Plans.flatMap((child) => collectPlanNodes(child))
      : [])
  ];
}

export function extractExplainPlan(explainRows) {
  const payload = explainRows?.[0]?.["QUERY PLAN"];
  const planRoot = Array.isArray(payload) ? payload[0]?.Plan : undefined;
  if (!planRoot) {
    throw new Error("EXPLAIN JSON output did not include a plan");
  }
  return planRoot;
}

export function summarizePlan(check, plan, options = {}) {
  const allowSeqscan = options.allowSeqscan === true;
  const nodes = collectPlanNodes(plan);
  const indexNames = Array.from(new Set(nodes.map((node) => node["Index Name"]).filter(Boolean))).sort();
  const functionNames = Array.from(new Set(nodes.map((node) => node["Function Name"]).filter(Boolean))).sort();
  const nodeTypes = Array.from(new Set(nodes.map((node) => node["Node Type"]).filter(Boolean))).sort();
  const watchedRelations = new Set(check.watchedRelations);
  const acceptedIndexPrefixes = check.acceptedIndexPrefixes ?? [];
  const acceptedSmallTableFallbackIndexes = check.acceptedSmallTableFallbackIndexes ?? [];
  const acceptedSmallTableFallbackMaxPlanRows = check.acceptedSmallTableFallbackMaxPlanRows ?? 20;
  const planRows = typeof plan["Plan Rows"] === "number" ? plan["Plan Rows"] : undefined;
  const sequentialScans = nodes
    .filter((node) => ["Seq Scan", "Parallel Seq Scan"].includes(node["Node Type"]))
    .filter((node) => watchedRelations.has(node["Relation Name"]))
    .map((node) => ({
      relation: node["Relation Name"],
      alias: node.Alias,
      nodeType: node["Node Type"]
    }));
  const usedExpectedIndexes = check.expectedIndexes.filter((indexName) =>
    indexNames.includes(indexName)
    || acceptedIndexPrefixes.some((prefix) => indexNames.some((usedIndexName) => usedIndexName.startsWith(prefix)))
  );
  const expectedFunctions = check.expectedFunctions ?? [];
  const usedExpectedFunctions = expectedFunctions.filter((functionName) => functionNames.includes(functionName));
  const allowSmallTableFallback = planRows === undefined || planRows <= acceptedSmallTableFallbackMaxPlanRows;
  const usedSmallTableFallbackIndexes = usedExpectedIndexes.length || !allowSmallTableFallback
    ? []
    : acceptedSmallTableFallbackIndexes.filter((indexName) => indexNames.includes(indexName));
  const reasons = [];
  if (check.expectedIndexes.length
      && !usedExpectedIndexes.length
      && !usedSmallTableFallbackIndexes.length
      && !usedExpectedFunctions.length) {
    reasons.push("expected_index_not_used");
  }
  if (expectedFunctions.length && !usedExpectedFunctions.length) reasons.push("expected_function_not_used");
  if (!allowSeqscan && sequentialScans.length) reasons.push("watched_relation_seq_scan");

  return {
    id: check.id,
    label: check.label,
    purpose: check.purpose,
    status: reasons.length ? "attention" : "ok",
    reasons,
    expectedIndexes: check.expectedIndexes,
    usedExpectedIndexes,
    expectedFunctions,
    usedExpectedFunctions,
    acceptedSmallTableFallbackIndexes,
    acceptedSmallTableFallbackMaxPlanRows,
    usedSmallTableFallbackIndexes,
    indexNames,
    functionNames,
    nodeTypes,
    sequentialScans,
    totalCost: typeof plan["Total Cost"] === "number" ? plan["Total Cost"] : undefined,
    planRows
  };
}

function queryPlanErrorReason(error) {
  const code = typeof error === "object" && error && "code" in error ? String(error.code) : undefined;
  if (code === "42P01") return "relation_missing";
  if (code === "42703") return "column_missing";
  return "explain_failed";
}

function queryPlanErrorSummary(error) {
  return {
    reason: queryPlanErrorReason(error),
    message: error instanceof Error ? error.message : String(error),
    ...(typeof error === "object" && error && "code" in error ? { code: String(error.code) } : {})
  };
}

function summarizePlanError(check, error) {
  const errorSummary = queryPlanErrorSummary(error);
  return {
    id: check.id,
    label: check.label,
    purpose: check.purpose,
    status: "attention",
    reasons: [errorSummary.reason],
    expectedIndexes: check.expectedIndexes,
    usedExpectedIndexes: [],
    acceptedSmallTableFallbackIndexes: check.acceptedSmallTableFallbackIndexes ?? [],
    acceptedSmallTableFallbackMaxPlanRows: check.acceptedSmallTableFallbackMaxPlanRows ?? 20,
    usedSmallTableFallbackIndexes: [],
    indexNames: [],
    nodeTypes: [],
    sequentialScans: [],
    error: errorSummary
  };
}

export function summarizeQueryPlanStatus(results) {
  const attention = results.filter((result) => result.status !== "ok");
  return {
    status: attention.length ? "attention" : "ok",
    checkedQueries: results.length,
    okQueries: results.length - attention.length,
    attentionQueries: attention.length
  };
}

async function explainCheck(client, check) {
  if (!check.disableIndexScan) {
    const result = await client.query(
      `explain (format json, costs true, analyze false, buffers false) ${check.sql}`,
      check.params
    );
    return extractExplainPlan(result.rows);
  }
  await client.query("set local enable_indexscan = off");
  const result = await client.query(
    `explain (format json, costs true, analyze false, buffers false) ${check.sql}`,
    check.params
  );
  await client.query("set local enable_indexscan = on");
  return extractExplainPlan(result.rows);
}

export async function readPostgresQueryPlanStatus(client, options = {}) {
  const checks = options.checks ?? hotQueryPlanChecks;
  const results = [];
  if (!options.allowSeqscan) {
    await client.query("set local enable_seqscan = off");
    await client.query("set local enable_sort = off");
  }
  let checkIndex = 0;
  for (const check of checks) {
    const savepoint = `query_plan_check_${++checkIndex}`;
    await client.query(`savepoint ${savepoint}`);
    try {
      const plan = await explainCheck(client, check);
      results.push(summarizePlan(check, plan, options));
      await client.query(`release savepoint ${savepoint}`);
    } catch (error) {
      await client.query(`rollback to savepoint ${savepoint}`);
      await client.query(`release savepoint ${savepoint}`);
      results.push(summarizePlanError(check, error));
    }
  }
  return {
    status: summarizeQueryPlanStatus(results).status,
    summary: summarizeQueryPlanStatus(results),
    checks: results
  };
}

export const defaultProductionReviewThresholds = {
  minProductionRows: 100_000,
  warnModifiedRowsSinceAnalyze: 100_000,
  warnSequentialScans: 100,
  warnSeqScanToIndexScanRatio: 5
};

function numberValue(value, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function nullableIso(value) {
  if (!value) return undefined;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

function productionReviewStatus(reasons) {
  return reasons.some((reason) => reason.startsWith("critical_"))
    ? "critical"
    : reasons.length
      ? "attention"
      : "ok";
}

export function normalizeProductionReviewTableRow(row, thresholds = defaultProductionReviewThresholds, options = {}) {
  const present = row.present !== false && Boolean(row.table_name);
  const rowEstimate = numberValue(row.live_tuples);
  const modifiedRowsSinceAnalyze = numberValue(row.modified_rows_since_analyze);
  const sequentialScans = numberValue(row.sequential_scans);
  const indexScans = numberValue(row.index_scans);
  const productionSized = rowEstimate >= thresholds.minProductionRows;
  const sequentialScanRatio = indexScans > 0 ? sequentialScans / indexScans : sequentialScans > 0 ? Infinity : 0;
  const reasons = [];

  if (!present) {
    return {
      table: row.table_name,
      present: false,
      productionSized: false,
      status: "critical",
      reasons: ["critical_watched_table_missing"],
      rowEstimate: 0,
      modifiedRowsSinceAnalyze: 0,
      sequentialScans: 0,
      indexScans: 0,
      sequentialScanRatio: 0
    };
  }

  if (
    !options.ignoreHistoricalUsageTelemetry
    && productionSized
    && modifiedRowsSinceAnalyze >= thresholds.warnModifiedRowsSinceAnalyze
  ) {
    reasons.push("production_table_stale_statistics");
  }
  if (
    !options.ignoreHistoricalUsageTelemetry
    && productionSized
    && sequentialScans >= thresholds.warnSequentialScans
    && sequentialScanRatio >= thresholds.warnSeqScanToIndexScanRatio
  ) {
    reasons.push("production_table_sequential_scan_pressure");
  }

  return {
    table: row.table_name,
    present,
    productionSized,
    status: productionReviewStatus(reasons),
    reasons,
    rowEstimate,
    modifiedRowsSinceAnalyze,
    sequentialScans,
    indexScans,
    sequentialScanRatio,
    lastAnalyze: nullableIso(row.last_analyze),
    lastAutoanalyze: nullableIso(row.last_autoanalyze)
  };
}

export function normalizeProductionReviewIndexRow(row, tableRowsByName, thresholds = defaultProductionReviewThresholds, options = {}) {
  const present = row.present !== false && Boolean(row.index_name);
  const rowEstimate = numberValue(tableRowsByName.get(row.table_name)?.live_tuples);
  const productionSized = rowEstimate >= thresholds.minProductionRows;
  const indexScans = numberValue(row.index_scans);
  const satisfiedByPlan = options.satisfiedByPlan === true;
  const reasons = [];

  if (!present && !satisfiedByPlan) reasons.push("critical_expected_index_missing");
  if (present && row.is_valid === false) reasons.push("critical_expected_index_invalid");
  if (present && row.is_ready === false) reasons.push("critical_expected_index_not_ready");
  if (
    !options.ignoreHistoricalUsageTelemetry
    && present
    && productionSized
    && indexScans === 0
    && !satisfiedByPlan
  ) {
    reasons.push("expected_index_unused_on_production_table");
  }

  return {
    table: row.table_name,
    index: row.index_name,
    present,
    valid: row.is_valid !== false,
    ready: row.is_ready !== false,
    satisfiedByPlan,
    productionSized,
    status: productionReviewStatus(reasons),
    reasons,
    rowEstimate,
    indexScans,
    tuplesRead: numberValue(row.tuples_read),
    tuplesFetched: numberValue(row.tuples_fetched),
    indexBytes: numberValue(row.index_bytes)
  };
}

function compactPlanReview(planResult) {
  if (!planResult) return undefined;
  return {
    status: planResult.status,
    reasons: planResult.reasons ?? [],
    expectedIndexes: planResult.expectedIndexes ?? [],
    usedExpectedIndexes: planResult.usedExpectedIndexes ?? [],
    usedSmallTableFallbackIndexes: planResult.usedSmallTableFallbackIndexes ?? [],
    indexNames: planResult.indexNames ?? [],
    nodeTypes: planResult.nodeTypes ?? [],
    planRows: planResult.planRows
  };
}

export function summarizeHotQueryPlanProductionReview(input = {}, options = {}) {
  const checks = input.checks ?? hotQueryPlanChecks;
  const thresholds = {
    ...defaultProductionReviewThresholds,
    ...(options.thresholds ?? {})
  };
  const tableRowsByName = new Map((input.tableRows ?? []).map((row) => [row.table_name, row]));
  const indexRowsByName = new Map((input.indexRows ?? []).map((row) => [row.index_name, row]));
  const planResultsById = new Map((input.planStatus?.checks ?? []).map((check) => [check.id, check]));
  const reviews = checks.map((check) => {
    const planReview = compactPlanReview(planResultsById.get(check.id));
    const tableReviews = [...new Set(check.watchedRelations ?? [])].map((tableName) =>
      normalizeProductionReviewTableRow(
        tableRowsByName.get(tableName) ?? { table_name: tableName, present: false },
        thresholds,
        options
      )
    );
    const planSatisfiedExpectedIndexes = new Set(planReview?.usedExpectedIndexes ?? []);
    // expectedIndexes is an alternative set for one query contract. Once the
    // current plan uses one expected index (and not a small-table fallback),
    // historical zero-scan telemetry on the unused alternatives is not a plan
    // defect.
    const planSatisfiedByExpectedIndex = planReview?.status === "ok"
      && planSatisfiedExpectedIndexes.size > 0
      && (planReview.usedSmallTableFallbackIndexes?.length ?? 0) === 0;
    const indexReviews = [...new Set(check.expectedIndexes ?? [])].map((indexName) => {
      const rawRow = indexRowsByName.get(indexName) ?? { index_name: indexName, present: false };
      return normalizeProductionReviewIndexRow(rawRow, tableRowsByName, thresholds, {
        satisfiedByPlan: planSatisfiedByExpectedIndex || planSatisfiedExpectedIndexes.has(indexName),
        ignoreHistoricalUsageTelemetry: options.ignoreHistoricalUsageTelemetry
      });
    });
    const reasons = [
      ...(planReview && planReview.status !== "ok" ? ["query_plan_attention"] : []),
      ...tableReviews.flatMap((table) => table.reasons),
      ...indexReviews.flatMap((index) => index.reasons)
    ];
    const uniqueReasons = [...new Set(reasons)];
    return {
      id: check.id,
      label: check.label,
      purpose: check.purpose,
      status: productionReviewStatus(uniqueReasons),
      reasons: uniqueReasons,
      productionSized: tableReviews.some((table) => table.productionSized),
      plan: planReview,
      tables: tableReviews,
      indexes: indexReviews
    };
  });
  const attention = reviews.filter((review) => review.status === "attention");
  const critical = reviews.filter((review) => review.status === "critical");
  const status = critical.length ? "critical" : attention.length ? "attention" : "ok";
  const summary = {
    status,
    checkedQueries: reviews.length,
    productionSizedQueries: reviews.filter((review) => review.productionSized).length,
    okQueries: reviews.filter((review) => review.status === "ok").length,
    attentionQueries: attention.length,
    criticalQueries: critical.length,
    planAttentionQueries: reviews.filter((review) => review.reasons.includes("query_plan_attention")).length,
    missingExpectedIndexes: reviews.reduce(
      (total, review) => total + review.indexes.filter((index) => index.reasons.includes("critical_expected_index_missing")).length,
      0
    ),
    unusedExpectedIndexesOnProductionTables: reviews.reduce(
      (total, review) => total + review.indexes.filter((index) => index.reasons.includes("expected_index_unused_on_production_table")).length,
      0
    ),
    staleProductionTableStatistics: reviews.reduce(
      (total, review) => total + review.tables.filter((table) => table.reasons.includes("production_table_stale_statistics")).length,
      0
    ),
    sequentialScanPressureTables: reviews.reduce(
      (total, review) => total + review.tables.filter((table) => table.reasons.includes("production_table_sequential_scan_pressure")).length,
      0
    ),
    requiredProductionSizedQueries: Number.isFinite(Number(options.requiredProductionSizedQueries))
      ? Number(options.requiredProductionSizedQueries)
      : 0,
    productionSizedCoverageSatisfied: !Number.isFinite(Number(options.requiredProductionSizedQueries))
      || reviews.filter((review) => review.productionSized).length >= Number(options.requiredProductionSizedQueries)
  };
  return applyProductionReviewRequirements({
    status,
    summary,
    thresholds,
    reviews
  }, options);
}

function applyProductionReviewRequirements(review, options = {}) {
  const requiredProductionSizedQueries = Number(options.requiredProductionSizedQueries);
  if (!Number.isFinite(requiredProductionSizedQueries) || requiredProductionSizedQueries <= 0) {
    return review;
  }
  const productionSizedQueries = numberValue(review.summary?.productionSizedQueries);
  if (productionSizedQueries >= requiredProductionSizedQueries) {
    return review;
  }
  return {
    ...review,
    status: "critical",
    summary: {
      ...review.summary,
      status: "critical",
      requiredProductionSizedQueries,
      productionSizedCoverageSatisfied: false
    },
    findings: [
      ...(review.findings ?? []),
      {
        severity: "critical",
        code: "production_review_insufficient_production_sized_queries",
        message: "production-data review did not cover enough production-sized hot read paths",
        productionSizedQueries,
        requiredProductionSizedQueries
      }
    ]
  };
}

async function loadProductionReviewTableRows(client, checks) {
  const watchedTables = [...new Set(checks.flatMap((check) => check.watchedRelations ?? []))].sort();
  const result = await client.query(
    `with watched(table_name) as (
       select unnest($1::text[])
     )
     select watched.table_name,
            cls.oid is not null as present,
            coalesce(stats.n_live_tup, 0)::bigint as live_tuples,
            coalesce(stats.n_mod_since_analyze, 0)::bigint as modified_rows_since_analyze,
            coalesce(stats.seq_scan, 0)::bigint as sequential_scans,
            coalesce(stats.idx_scan, 0)::bigint as index_scans,
            stats.last_analyze,
            stats.last_autoanalyze
     from watched
     left join pg_namespace namespace
       on namespace.nspname = current_schema()
     left join pg_class cls
       on cls.relname = watched.table_name
      and cls.relnamespace = namespace.oid
      and cls.relkind in ('r', 'p')
     left join pg_stat_user_tables stats
       on stats.relid = cls.oid
     order by watched.table_name asc`,
    [watchedTables]
  );
  return result.rows;
}

async function loadProductionReviewIndexRows(client, checks) {
  const expectedIndexes = [...new Set(checks.flatMap((check) => check.expectedIndexes ?? []))].sort();
  const result = await client.query(
    `with watched(index_name) as (
       select unnest($1::text[])
     )
     select watched.index_name,
            table_cls.relname as table_name,
            index_cls.oid is not null as present,
            coalesce(idx.indisvalid, false) as is_valid,
            coalesce(idx.indisready, false) as is_ready,
            case when index_cls.oid is null then 0 else pg_relation_size(index_cls.oid) end::bigint as index_bytes,
            coalesce(stats.idx_scan, 0)::bigint as index_scans,
            coalesce(stats.idx_tup_read, 0)::bigint as tuples_read,
            coalesce(stats.idx_tup_fetch, 0)::bigint as tuples_fetched
     from watched
     left join pg_namespace namespace
       on namespace.nspname = current_schema()
     left join pg_class index_cls
       on index_cls.relname = watched.index_name
      and index_cls.relnamespace = namespace.oid
      and index_cls.relkind = 'i'
     left join pg_index idx
       on idx.indexrelid = index_cls.oid
     left join pg_class table_cls
       on table_cls.oid = idx.indrelid
     left join pg_stat_user_indexes stats
       on stats.indexrelid = index_cls.oid
     order by watched.index_name asc`,
    [expectedIndexes]
  );
  return result.rows;
}

export async function readPostgresQueryPlanProductionReview(client, options = {}) {
  const checks = options.checks ?? hotQueryPlanChecks;
  const planStatus = options.planStatus ?? await readPostgresQueryPlanStatus(client, options);
  const tableRows = options.tableRows ?? await loadProductionReviewTableRows(client, checks);
  const indexRows = options.indexRows ?? await loadProductionReviewIndexRows(client, checks);
  return summarizeHotQueryPlanProductionReview({
    checks,
    planStatus,
    tableRows,
    indexRows
  }, options);
}

function nonNegativeIntegerArg(args, name, fallback, max = 1_000_000_000) {
  const index = args.indexOf(name);
  if (index < 0) return fallback;
  const value = Number(args[index + 1]);
  return Number.isFinite(value) && value >= 0 ? Math.min(Math.floor(value), max) : fallback;
}

function productionReviewCliOptions(args) {
  return {
    thresholds: {
      minProductionRows: nonNegativeIntegerArg(args, "--production-min-rows", defaultProductionReviewThresholds.minProductionRows),
      warnModifiedRowsSinceAnalyze: nonNegativeIntegerArg(args, "--warn-modified-rows-since-analyze", defaultProductionReviewThresholds.warnModifiedRowsSinceAnalyze),
      warnSequentialScans: nonNegativeIntegerArg(args, "--warn-sequential-scans", defaultProductionReviewThresholds.warnSequentialScans),
      warnSeqScanToIndexScanRatio: nonNegativeIntegerArg(args, "--warn-seqscan-index-ratio", defaultProductionReviewThresholds.warnSeqScanToIndexScanRatio)
    },
    requiredProductionSizedQueries: nonNegativeIntegerArg(args, "--require-production-sized-queries", 0)
  };
}

function isMainModule() {
  return process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes("--help") || args.includes("-h")) {
    printHelp();
    return;
  }
  const strict = args.includes("--strict");
  if (args.includes("--coverage")) {
    const coverage = summarizeHotQueryPlanFilterCoverage();
    console.log(JSON.stringify({
      checkedAt: new Date().toISOString(),
      strict,
      ...coverage
    }, null, 2));
    if (strict && coverage.status !== "ok") {
      process.exitCode = 1;
    }
    return;
  }
  const allowSeqscan = args.includes("--allow-seqscan");
  const productionReview = args.includes("--production-review");
  const productionReviewOptions = productionReview ? productionReviewCliOptions(args) : {};

  const root = resolveRepoRoot(process.cwd());
  await loadDotEnv(join(root, ".env"));

  const connectionString = process.env.FOUNDRY_DATABASE_URL || process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("FOUNDRY_DATABASE_URL or DATABASE_URL is required.");
  }

  const pool = new Pool({ connectionString, max: 1 });
  const client = await pool.connect();
  let transactionStarted = false;

  try {
    await client.query("begin transaction read only");
    transactionStarted = true;
    const diagnostics = productionReview
      ? await readPostgresQueryPlanProductionReview(client, { allowSeqscan, ...productionReviewOptions })
      : await readPostgresQueryPlanStatus(client, { allowSeqscan });
    const schemaResult = await client.query("select current_schema() as schema");
    console.log(JSON.stringify({
      checkedAt: new Date().toISOString(),
      schema: schemaResult.rows[0]?.schema ?? null,
      strict,
      allowSeqscan,
      productionReview,
      ...diagnostics
    }, null, 2));
    if (strict && diagnostics.status !== "ok") {
      process.exitCode = 1;
    }
    await client.query("commit");
    transactionStarted = false;
  } catch (error) {
    if (transactionStarted) {
      try {
        await client.query("rollback");
      } catch {
        // Preserve the original diagnostic error.
      }
    }
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

if (isMainModule()) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.stack ?? error.message : error);
    process.exitCode = 1;
  });
}
