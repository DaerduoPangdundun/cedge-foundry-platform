import {runProjectAuthorityMetadata, readProjectAuthorityMetadata, type ProjectAuthorityMetadataPersistenceRequest} from "../../../../platform/projects/access/platform_project_authority_metadata_snapshot.js";
import pg from "pg";
import { projectResourceReadAccessSql } from "./platform_project_resource_read_access_sql.js";
import {
  decodeProjectCursor,
  decodeProjectResourceCursor,
  type PlatformProjectOntologyResourceAccessReplaceOperation,
  type PlatformProjectOntologyResourceAccessStoredPolicy,
  type PlatformProjectOntologyResourceAccessTarget,
  type PlatformProjectListFilters,
  type PlatformProjectResourceDeleteOperation,
  type PlatformProjectResourceListFilters,
  type PlatformProjectResourcePersistence,
  type PlatformProjectResourceSearchFilters,
  type PlatformProjectResourceUpsertOperation,
  type PlatformProjectUpsertOperation
} from "../../../../platform/projects/resources/platform_project_resource_persistence.js";
import type {
  PlatformProjectOntologyResourceAccessPolicy,
  PlatformProjectOntologyResourceCapability,
  PlatformProjectOntologyResourceKind,
  PlatformProjectRecord,
  PlatformProjectStorageRecord,
  PlatformProjectResourceRecord
} from "../../../../platform/projects/platform_project_contract.js";
import type { PlatformTenantScope, ResolvedPlatformTenantScope } from "../../../../platform/tenancy/platform_tenant_scope.js";
import { platformTenantScope } from "../../../../platform/tenancy/platform_tenant_scope.js";
import { projectResourceDirectoryRecord } from "../../../../platform/projects/resources/platform_project_resource_directory.js";
import { boundedLimit } from "../platform_persistence_postgres_model.js";
import {
  mappedPostgresValues,
  serializedPostgresJsonbBatches,
  serializedPostgresJsonbValue
} from "../platform_persistence_postgres_jsonb_batches.js";
import { PlatformPersistenceConflictError } from "../../platform_persistence_helpers.js";
import {
  queryPostgresTenant,
  withPostgresTenantQueryContext,
  setPostgresTenantContext
} from "../platform_persistence_postgres_tenant.js";
import { lockPostgresProjectResourceFileScope } from "./platform_persistence_postgres_project_files.js";

const PROJECT_RESOURCE_SEARCH_LIMIT_MAX = 500;
const PROJECT_RESOURCE_BATCHED_SEARCH_LIMIT_MAX = 50000;
const PROJECT_RESOURCE_KERNEL_KIND = "platform.project-resource";
const ONTOLOGY_RESOURCE_ACCESS_TARGET_LIMIT = 10_000;
export const PROJECT_RESOURCE_SEARCH_TEXT_MAX_BYTES = 64 * 1024;

function projectResourceKernelId(projectId: string, resourceId: string): string {
  return `project-resource/${projectId}/${resourceId}`;
}

/**
 * Project role is a request-principal view, not canonical storage state. Strip
 * both the legacy compatibility role and all derived access before JSONB write.
 */
export function projectStorageRecord(project: PlatformProjectRecord): PlatformProjectStorageRecord {
  const { role: _compatibilityRole, effectiveAccess: _effectiveAccess, ...stored } = project;
  return stored;
}

interface PostgresOntologyResourceAccessRow {
  resource_kind: PlatformProjectOntologyResourceKind;
  resource_id: string;
  inheritance: "project" | "restricted";
  revision: string | number;
  updated_at: Date | string;
  updated_by: string;
  principal_id: string | null;
  capability: PlatformProjectOntologyResourceCapability | null;
}

export async function replacePostgresProjectOntologyResourceAccess(
  client: pg.PoolClient,
  operation: PlatformProjectOntologyResourceAccessReplaceOperation
): Promise<void> {
  const tenant = await setPostgresTenantContext(client, operation);
  const key = [
    tenant.organizationId,
    tenant.spaceId,
    operation.namespace,
    operation.projectId,
    operation.policy.resourceKind,
    operation.policy.resourceId
  ];
  const result = operation.expectedRevision === null
    ? await client.query(
        `insert into platform_project_ontology_resource_access_policies
          (organization_id, space_id, namespace, project_id, resource_kind, resource_id,
           inheritance, revision, updated_at, updated_by)
         values ($1, $2, $3, $4, $5, $6, $7, 1, $8::timestamptz, $9)
         on conflict do nothing
         returning revision`,
        [...key, operation.policy.inheritance, operation.updatedAt, operation.updatedBy]
      )
    : await client.query(
        `update platform_project_ontology_resource_access_policies
         set resource_id = $6,
             inheritance = $7,
             revision = revision + 1,
             updated_at = $8::timestamptz,
             updated_by = $9
         where organization_id = $1 and space_id = $2 and namespace = $3 and project_id = $4
           and resource_kind = $5 and resource_id_key = lower($6) and revision = $10::bigint
         returning revision`,
        [...key, operation.policy.inheritance, operation.updatedAt, operation.updatedBy, operation.expectedRevision]
      );
  if (result.rowCount !== 1) {
    throw new PlatformPersistenceConflictError(
      `ontology resource access policy ${operation.policy.resourceKind}/${operation.policy.resourceId} changed before atomic write`
    );
  }

  await client.query(
    `delete from platform_project_ontology_resource_access_grants
     where organization_id = $1 and space_id = $2 and namespace = $3 and project_id = $4
       and resource_kind = $5 and resource_id_key = lower($6)`,
    key
  );
  if (operation.policy.inheritance !== "restricted" || !operation.policy.grants.length) return;
  const rows = operation.policy.grants.flatMap((grant) =>
    grant.capabilities.map((capability) => ({ principal_id: grant.principalId, capability }))
  );
  const grants = serializedPostgresJsonbValue(rows, {
    valueLabel: `ontology resource access grants ${operation.projectId}/${operation.policy.resourceId}`
  });
  await client.query(
    `insert into platform_project_ontology_resource_access_grants
      (organization_id, space_id, namespace, project_id, resource_kind, resource_id_key, principal_id, capability)
     select $1, $2, $3, $4, $5, lower($6), candidate.principal_id, candidate.capability
     from jsonb_to_recordset($7::jsonb) as candidate(principal_id text, capability text)`,
    [...key, grants.json]
  );
}

export async function upsertPostgresProject(
  client: pg.PoolClient,
  operation: PlatformProjectUpsertOperation
): Promise<void> {
  const tenant = await setPostgresTenantContext(client, operation);
  const project = operation.project;
  const storedProject = projectStorageRecord(project);
  const expectedUpdatedAt = operation.expectedUpdatedAt;
  if (operation.expectedProject) {
    if (typeof expectedUpdatedAt !== "string" || operation.expectedProject.projectId !== project.projectId) throw new Error("Invalid exact project head");
    const result = await client.query(`update platform_projects set name=$5,status=$6,icon=$7,tags=$8::jsonb,members=$9::jsonb,
      metadata=$10::jsonb,payload=$11::jsonb,created_at=$12::timestamptz,created_by=$13,updated_at=$14::timestamptz,updated_by=$15
      where organization_id=$1 and space_id=$2 and namespace=$3 and project_id=$4 and updated_at=$16::timestamptz and payload=$17::jsonb returning project_id`,
      [tenant.organizationId,tenant.spaceId,operation.namespace,project.projectId,project.name,project.status,project.icon,
        serializedPostgresJsonbValue(project.tags ?? [],{valueLabel:"project tags"}).json,
        serializedPostgresJsonbValue(project.members ?? [],{valueLabel:"project members"}).json,
        serializedPostgresJsonbValue(project.metadata ?? {},{valueLabel:"project metadata"}).json,
        serializedPostgresJsonbValue(storedProject,{valueLabel:"project"}).json,project.createdAt,project.createdBy,project.updatedAt,project.updatedBy,
        expectedUpdatedAt,serializedPostgresJsonbValue(projectStorageRecord(operation.expectedProject),{valueLabel:"expected project"}).json]);
    if (result.rowCount !== 1) throw new PlatformPersistenceConflictError(`project ${project.projectId} changed before atomic write`);
    return;
  }
  const conflictClause = expectedUpdatedAt === null
    ? "do nothing"
    : `do update set name = excluded.name,
                   status = excluded.status,
                   icon = excluded.icon,
                   tags = excluded.tags,
                   members = excluded.members,
                   metadata = excluded.metadata,
                   payload = excluded.payload,
                   created_at = excluded.created_at,
                   created_by = excluded.created_by,
                   updated_at = excluded.updated_at,
                   updated_by = excluded.updated_by${expectedUpdatedAt === undefined
      ? ""
      : " where platform_projects.updated_at = $16::timestamptz"}`;
  const params = [
    tenant.organizationId,
    tenant.spaceId,
    operation.namespace,
    project.projectId,
    project.name,
    project.status,
    project.icon,
    serializedPostgresJsonbValue(project.tags ?? [], { valueLabel: "project tags" }).json,
    serializedPostgresJsonbValue(project.members ?? [], { valueLabel: "project members" }).json,
    serializedPostgresJsonbValue(project.metadata ?? {}, { valueLabel: "project metadata" }).json,
    serializedPostgresJsonbValue(storedProject, { valueLabel: "project" }).json,
    project.createdAt,
    project.createdBy,
    project.updatedAt,
    project.updatedBy,
    ...(typeof expectedUpdatedAt === "string" ? [expectedUpdatedAt] : [])
  ];
  const result = await client.query(
    `insert into platform_projects
      (organization_id, space_id, namespace, project_id, name, status, icon,
       tags, members, metadata, payload, created_at, created_by, updated_at, updated_by)
     values ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9::jsonb, $10::jsonb, $11::jsonb,
             $12::timestamptz, $13, $14::timestamptz, $15)
     on conflict (organization_id, space_id, namespace, project_id)
     ${conflictClause}
     returning project_id`,
    params
  );
  if (expectedUpdatedAt !== undefined && result.rowCount !== 1) {
    throw new PlatformPersistenceConflictError(`project ${project.projectId} changed before atomic write`);
  }
}

export async function upsertPostgresProjects(
  client: pg.PoolClient,
  operations: PlatformProjectUpsertOperation[]
): Promise<void> {
  if (operations.some((operation) => operation.expectedUpdatedAt !== undefined)) {
    throw new Error("conditional project upserts must use the atomic single-row write path");
  }
  for (const group of projectOperationTenantGroups(operations)) {
    await setPostgresTenantContext(client, group[0]);
    for (const batch of serializedPostgresJsonbBatches(group, (operation) => {
      const tenant = platformTenantScope(operation);
      const project = operation.project;
      const storedProject = projectStorageRecord(project);
      return {
        organization_id: tenant.organizationId,
        space_id: tenant.spaceId,
        namespace: operation.namespace,
        project_id: project.projectId,
        name: project.name,
        status: project.status,
        icon: project.icon,
        tags: project.tags ?? [],
        members: project.members ?? [],
        metadata: project.metadata ?? {},
        payload: storedProject,
        created_at: project.createdAt,
        created_by: project.createdBy,
        updated_at: project.updatedAt,
        updated_by: project.updatedBy
      };
    }, { rowLabel: (row) => row.project_id })) {
      await client.query(
      `insert into platform_projects
        (organization_id, space_id, namespace, project_id, name, status, icon,
         tags, members, metadata, payload, created_at, created_by, updated_at, updated_by)
       select rows.organization_id, rows.space_id, rows.namespace, rows.project_id, rows.name,
              rows.status, rows.icon, rows.tags, rows.members, rows.metadata, rows.payload,
              rows.created_at::timestamptz, rows.created_by, rows.updated_at::timestamptz, rows.updated_by
       from jsonb_to_recordset($1::jsonb) as rows(
         organization_id text,
         space_id text,
         namespace text,
         project_id text,
         name text,
         status text,
         icon text,
         tags jsonb,
         members jsonb,
         metadata jsonb,
         payload jsonb,
         created_at text,
         created_by text,
         updated_at text,
         updated_by text
       )
       on conflict (organization_id, space_id, namespace, project_id)
       do update set name = excluded.name,
                     status = excluded.status,
                     icon = excluded.icon,
                     tags = excluded.tags,
                     members = excluded.members,
                     metadata = excluded.metadata,
                     payload = excluded.payload,
                     created_at = excluded.created_at,
                     created_by = excluded.created_by,
                     updated_at = excluded.updated_at,
                     updated_by = excluded.updated_by`,
        [batch.json]
      );
    }
  }
}

export async function upsertPostgresProjectResource(
  client: pg.PoolClient,
  operation: PlatformProjectResourceUpsertOperation
): Promise<void> {
  await assertPostgresProjectResourceExpectations(client, [operation]);
  const tenant = await setPostgresTenantContext(client, operation);
  await savePostgresProjectResources(client, [operation]);
  await refreshPostgresProjectResourceSummaries(client, [{
    organization_id: tenant.organizationId,
    space_id: tenant.spaceId,
    namespace: operation.namespace,
    project_id: operation.resource.projectId
  }]);
}

export async function deletePostgresProjectResource(
  client: pg.PoolClient,
  operation: PlatformProjectResourceDeleteOperation
): Promise<void> {
  const tenant = await setPostgresTenantContext(client, operation);
  const params = [
    tenant.organizationId,
    tenant.spaceId,
    operation.namespace,
    operation.projectId,
    operation.resourceId
  ];
  const kernelResourceId = projectResourceKernelId(operation.projectId, operation.resourceId);
  const kernelParams = [tenant.organizationId, tenant.spaceId, operation.namespace, kernelResourceId, PROJECT_RESOURCE_KERNEL_KIND];
  // Match the resource-upsert and file-write order used by upload batches.
  await lockPostgresProjectResourceWrite(client, tenant, operation.namespace, operation.projectId, kernelResourceId);
  await client.query(
    `select 1 from platform_resources
     where organization_id = $1 and space_id = $2 and namespace = $3
       and resource_id = $4 and kind_id = $5
     for update`,
    kernelParams
  );
  await lockPostgresProjectResourceFileScope(client, tenant, operation);
  // Keep ledger evidence, but retire every file branch under the same lock
  // as its manifests. Other providers may share this resource identity.
  await client.query(
    `update platform_dataset_kernel_projection_heads
     set projection_status = 'blocked'
     where organization_id = $1 and space_id = $2 and namespace = $3
       and dataset ->> 'projectId' = $4 and dataset ->> 'resourceId' = $5
       and provider = 'project_resource_files' and projection_status = 'ready'`,
    params
  );
  await client.query(
    `delete from platform_project_resource_file_manifests
     where organization_id = $1 and space_id = $2 and namespace = $3 and project_id = $4 and resource_id = $5`,
    params
  );
  await client.query(
    `delete from platform_project_resource_file_branches
     where organization_id = $1 and space_id = $2 and namespace = $3 and project_id = $4 and resource_id = $5`,
    params
  );
  await client.query(
    `delete from platform_project_resource_file_transaction_refs
     where organization_id = $1 and space_id = $2 and namespace = $3 and project_id = $4 and resource_id = $5`,
    params
  );
  await client.query(
    `delete from platform_project_resource_file_transactions
     where organization_id = $1 and space_id = $2 and namespace = $3 and project_id = $4 and resource_id = $5`,
    params
  );
  await client.query(
    `delete from platform_project_resource_files
     where organization_id = $1 and space_id = $2 and namespace = $3 and project_id = $4 and resource_id = $5`,
    params
  );
  await client.query(
    `delete from platform_project_resource_file_contents
     where organization_id = $1 and space_id = $2 and namespace = $3 and project_id = $4 and resource_id = $5`,
    params
  );
  await client.query(
    `delete from platform_project_resource_file_summary
     where organization_id = $1 and space_id = $2 and namespace = $3 and project_id = $4 and resource_id = $5`,
    params
  );
  await client.query(
    `delete from platform_resources
     where organization_id = $1 and space_id = $2 and namespace = $3
       and resource_id = $4 and kind_id = $5`,
    kernelParams
  );
  await refreshPostgresProjectResourceSummaries(client, [{
    organization_id: tenant.organizationId,
    space_id: tenant.spaceId,
    namespace: operation.namespace,
    project_id: operation.projectId
  }]);
}

export async function upsertPostgresProjectResources(
  client: pg.PoolClient,
  operations: PlatformProjectResourceUpsertOperation[]
): Promise<void> {
  await assertPostgresProjectResourceExpectations(client, operations);
  await setPostgresTenantContext(client, operations[0]);
  await savePostgresProjectResources(client, operations);
  await refreshPostgresProjectResourceSummaries(client, mappedPostgresValues(operations, (operation) => {
    const tenant = platformTenantScope(operation);
    return {
      organization_id: tenant.organizationId,
      space_id: tenant.spaceId,
      namespace: operation.namespace,
      project_id: operation.resource.projectId
    };
  }));
}

async function savePostgresProjectResources(
  client: pg.PoolClient,
  operations: PlatformProjectResourceUpsertOperation[]
): Promise<void> {
  for (const group of projectOperationTenantGroups(operations)) {
    await setPostgresTenantContext(client, group[0]);
    for (const batch of serializedPostgresJsonbBatches(group, (operation) => {
      const tenant = platformTenantScope(operation);
      const resource = operation.resource;
      return {
        organization_id: tenant.organizationId,
        space_id: tenant.spaceId,
        namespace: operation.namespace,
        project_id: resource.projectId,
        public_resource_id: resource.resourceId,
        kernel_resource_id: projectResourceKernelId(resource.projectId, resource.resourceId),
        name: resource.name,
        status: resource.status,
        resource_type: resource.resourceType,
        placement: resource.placement ?? "files",
        reference_kind: resource.reference?.kind ?? null,
        search_text: projectResourceSearchText(resource),
        directory_payload: projectResourceDirectoryRecord(resource),
        body: resource,
        metadata: projectResourceKernelMetadata(resource),
        created_at: resource.createdAt,
        created_by: resource.createdBy,
        updated_at: resource.updatedAt,
        updated_by: resource.updatedBy
      };
    }, { rowLabel: (row) => row.public_resource_id })) {
      const result = await client.query(
        `with input_rows as (
           select rows.*
           from jsonb_to_recordset($1::jsonb) as rows(
             organization_id text, space_id text, namespace text, project_id text,
             public_resource_id text, kernel_resource_id text, name text, status text,
             resource_type text, placement text, reference_kind text, search_text text,
             directory_payload jsonb, body jsonb, metadata jsonb,
             created_at text, created_by text, updated_at text, updated_by text
           )
         ), kinds as (
           insert into platform_resource_kinds
             (organization_id, space_id, namespace, kind_id, display_name, description, scope, lifecycle,
              current_schema_version, json_schema, metadata, created_at, updated_at)
           select distinct organization_id, space_id, namespace, '${PROJECT_RESOURCE_KERNEL_KIND}',
             'Project resource',
             'Canonical governed project-resource envelope; file transaction history remains in the Dataset Kernel.',
             'project', 'versioned', 1,
             '{"type":"object","required":["projectId","resourceId","resourceType","status"]}'::jsonb,
             '{"owner":"platform-projects","searchProjection":"platform_project_resource_search_projection"}'::jsonb,
             min(created_at::timestamptz) over (partition by organization_id, space_id, namespace),
             max(updated_at::timestamptz) over (partition by organization_id, space_id, namespace)
           from input_rows
           on conflict (organization_id, space_id, namespace, kind_id) do update set
             display_name = excluded.display_name, description = excluded.description,
             scope = excluded.scope, lifecycle = excluded.lifecycle,
             current_schema_version = excluded.current_schema_version, json_schema = excluded.json_schema,
             metadata = platform_resource_kinds.metadata || excluded.metadata, updated_at = excluded.updated_at
           returning organization_id, space_id, namespace
         ), saved as (
           insert into platform_resources
             (organization_id, space_id, namespace, resource_id, kind_id, project_id, name, status,
              schema_version, revision, body, metadata, created_at, created_by, updated_at, updated_by, archived_at)
           select rows.organization_id, rows.space_id, rows.namespace, rows.kernel_resource_id,
             '${PROJECT_RESOURCE_KERNEL_KIND}', rows.project_id, rows.name, rows.status, 1, 1,
             rows.body, rows.metadata, rows.created_at::timestamptz, rows.created_by,
             rows.updated_at::timestamptz, rows.updated_by,
             case when rows.status in ('archived', 'deleted') then rows.updated_at::timestamptz else null end
           from input_rows rows
           join kinds using (organization_id, space_id, namespace)
           on conflict (organization_id, space_id, namespace, resource_id) do update set
             kind_id = excluded.kind_id, project_id = excluded.project_id, name = excluded.name,
             status = excluded.status, schema_version = excluded.schema_version,
             revision = platform_resources.revision + 1, body = excluded.body, metadata = excluded.metadata,
             updated_at = excluded.updated_at, updated_by = excluded.updated_by, archived_at = excluded.archived_at
           returning *
         ), versioned as (
           insert into platform_resource_versions
             (organization_id, space_id, namespace, resource_id, revision, kind_id, project_id, name, status,
              schema_version, body, metadata, change_kind, changed_at, changed_by)
           select organization_id, space_id, namespace, resource_id, revision, kind_id, project_id, name,
             status, schema_version, body, metadata,
             case when revision = 1 then 'created' else 'updated' end, updated_at, updated_by
           from saved
           returning organization_id, space_id, namespace, resource_id
         )
         insert into platform_project_resource_search_projection
           (organization_id, space_id, namespace, project_id, resource_id, kernel_resource_id,
            resource_type, placement, reference_kind, status, search_text, directory_payload, updated_at)
         select rows.organization_id, rows.space_id, rows.namespace, rows.project_id,
           rows.public_resource_id, rows.kernel_resource_id, rows.resource_type, rows.placement, rows.reference_kind, rows.status,
           rows.search_text, rows.directory_payload, rows.updated_at::timestamptz
         from input_rows rows
         join versioned on versioned.organization_id = rows.organization_id
           and versioned.space_id = rows.space_id and versioned.namespace = rows.namespace
           and versioned.resource_id = rows.kernel_resource_id
         on conflict (organization_id, space_id, namespace, project_id, resource_id) do update set
           kernel_resource_id = excluded.kernel_resource_id, resource_type = excluded.resource_type,
           placement = excluded.placement, reference_kind = excluded.reference_kind,
           status = excluded.status, search_text = excluded.search_text,
           directory_payload = excluded.directory_payload, updated_at = excluded.updated_at`,
        [batch.json]
      );
      if (result.rowCount !== batch.rowCount) {
        throw new Error(`project resource kernel upsert saved ${result.rowCount ?? 0} of ${batch.rowCount} resources`);
      }
    }
  }
}

async function lockPostgresProjectResourceWrite(
  client: pg.PoolClient,
  tenant: ResolvedPlatformTenantScope,
  namespace: string,
  projectId: string,
  kernelResourceId: string
): Promise<void> {
  // Use Unit Separator since PostgreSQL text values cannot contain NUL bytes.
  const key = [tenant.organizationId, tenant.spaceId, namespace, projectId, kernelResourceId].join("\u001f");
  await client.query("select pg_advisory_xact_lock(hashtextextended($1, 0))", [key]);
}

async function assertPostgresProjectResourceExpectations(
  client: pg.PoolClient,
  operations: PlatformProjectResourceUpsertOperation[]
): Promise<void> {
  const ordered = [...operations].sort((left, right) => [
      left.organizationId ?? "",
      left.spaceId ?? "",
      left.namespace,
      left.resource.projectId,
      left.resource.resourceId
    ].join("\0").localeCompare([
      right.organizationId ?? "",
      right.spaceId ?? "",
      right.namespace,
      right.resource.projectId,
      right.resource.resourceId
    ].join("\0")));
  for (const operation of ordered) {
    const tenant = await setPostgresTenantContext(client, operation);
    const kernelResourceId = projectResourceKernelId(operation.resource.projectId, operation.resource.resourceId);
    await lockPostgresProjectResourceWrite(client, tenant, operation.namespace, operation.resource.projectId, kernelResourceId);
    if (operation.expectedUpdatedAt === undefined) continue;
    const result = await client.query(
      `select 1
       from platform_resources
       where organization_id = $1 and space_id = $2 and namespace = $3
         and project_id = $4 and resource_id = $5 and kind_id = $6
         and ($7::timestamptz is null or updated_at = $7::timestamptz)
       for update`,
      [
        tenant.organizationId,
        tenant.spaceId,
        operation.namespace,
        operation.resource.projectId,
        kernelResourceId,
        PROJECT_RESOURCE_KERNEL_KIND,
        operation.expectedUpdatedAt
      ]
    );
    const expectationMet = operation.expectedUpdatedAt === null
      ? result.rowCount === 0
      : result.rowCount === 1;
    if (!expectationMet) {
      throw new PlatformPersistenceConflictError(`project resource ${operation.resource.resourceId} changed before atomic write`);
    }
  }
}

interface ProjectResourceSummaryScope {
  organization_id: string;
  space_id: string;
  namespace: string;
  project_id: string;
}

async function refreshPostgresProjectResourceSummaries(
  client: pg.PoolClient,
  scopes: Iterable<ProjectResourceSummaryScope>
): Promise<void> {
  const uniqueScopes = new Map<string, ProjectResourceSummaryScope>();
  for (const scope of scopes) {
    uniqueScopes.set(
      `${scope.organization_id}\n${scope.space_id}\n${scope.namespace}\n${scope.project_id}`,
      scope
    );
  }
  for (const batch of serializedPostgresJsonbBatches(uniqueScopes.values(), (scope) => scope, {
    maxRows: 1000,
    rowLabel: (row) => `${row.organization_id}:${row.space_id}:${row.namespace}:${row.project_id}`
  })) {
    await client.query(
    `with scopes as (
       select distinct rows.organization_id, rows.space_id, rows.namespace, rows.project_id
       from jsonb_to_recordset($1::jsonb) as rows(
         organization_id text,
         space_id text,
         namespace text,
         project_id text
       )
     )
     delete from platform_project_resource_summary summary
     using scopes
     where summary.organization_id = scopes.organization_id
       and summary.space_id = scopes.space_id
       and summary.namespace = scopes.namespace
       and summary.project_id = scopes.project_id`,
      [batch.json]
    );
    await client.query(
    `with scopes as (
       select distinct rows.organization_id, rows.space_id, rows.namespace, rows.project_id
       from jsonb_to_recordset($1::jsonb) as rows(
         organization_id text,
         space_id text,
         namespace text,
         project_id text
       )
     )
     insert into platform_project_resource_summary
      (organization_id, space_id, namespace, project_id, resource_type, status, resources, latest_updated_at, refreshed_at)
     select resources.organization_id,
            resources.space_id,
            resources.namespace,
            resources.project_id,
            resources.resource_type,
            resources.status,
            count(*)::int as resources,
            max(resources.updated_at) as latest_updated_at,
            now() as refreshed_at
     from platform_project_resource_search_projection resources
     join scopes
       on scopes.organization_id = resources.organization_id
      and scopes.space_id = resources.space_id
      and scopes.namespace = resources.namespace
      and scopes.project_id = resources.project_id
     group by resources.organization_id, resources.space_id, resources.namespace, resources.project_id, resources.resource_type, resources.status`,
      [batch.json]
    );
  }
}

function projectOperationTenantGroups<T extends PlatformTenantScope>(operations: T[]): T[][] {
  const groups = new Map<string, T[]>();
  for (const operation of operations) {
    const tenant = platformTenantScope(operation);
    const key = `${tenant.organizationId}\u0000${tenant.spaceId}`;
    const group = groups.get(key) ?? [];
    group.push(operation);
    groups.set(key, group);
  }
  return [...groups.values()];
}

export function projectResourceKernelMetadata(
  resource: PlatformProjectResourceRecord
): Record<string, unknown> {
  const sourceMetadata = resource.metadata
    && typeof resource.metadata === "object"
    && !Array.isArray(resource.metadata)
    && resource.metadata.benchmark === true
    ? { benchmark: true }
    : undefined;
  return {
    publicResourceId: resource.resourceId,
    resourceType: resource.resourceType,
    resourceKind: resource.kind,
    icon: resource.icon,
    ...(resource.section ? { section: resource.section } : {}),
    ...(resource.sourceUrl ? { sourceUrl: resource.sourceUrl } : {}),
    searchText: projectResourceSearchText(resource),
    ...(sourceMetadata ? { sourceMetadata } : {})
  };
}

export function projectResourceSearchText(resource: PlatformProjectResourceRecord): string {
  const text = [
    resource.name,
    resource.resourceId,
    resource.kind,
    resource.resourceType,
    resource.status,
    resource.section,
    resource.sourceUrl,
    ...(resource.tags ?? []),
    ...(resource.fileNames ?? []),
    safeJsonText(resource.metadata)
  ].filter(Boolean).join("\n").toLowerCase();
  return truncateUtf8(text, PROJECT_RESOURCE_SEARCH_TEXT_MAX_BYTES);
}

function truncateUtf8(value: string, maxBytes: number): string {
  const bytes = Buffer.from(value, "utf8");
  return bytes.length <= maxBytes
    ? value
    : bytes.subarray(0, maxBytes).toString("utf8");
}

function safeJsonText(value: unknown): string {
  if (!value) return "";
  try {
    return JSON.stringify(value);
  } catch {
    return "";
  }
}

function escapePostgresLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, (match) => `\\${match}`);
}

function postgresOntologyResourceAccessPolicies(
  rows: PostgresOntologyResourceAccessRow[]
): PlatformProjectOntologyResourceAccessStoredPolicy[] {
  const policies = new Map<string, PlatformProjectOntologyResourceAccessStoredPolicy>();
  const grants = new Map<string, Map<string, Set<PlatformProjectOntologyResourceCapability>>>();
  for (const row of rows) {
    const key = `${row.resource_kind}\0${row.resource_id}`;
    if (!policies.has(key)) {
      policies.set(key, {
        policy: {
          resourceKind: row.resource_kind,
          resourceId: row.resource_id,
          inheritance: row.inheritance,
          grants: []
        },
        revision: Number(row.revision),
        updatedAt: row.updated_at instanceof Date ? row.updated_at.toISOString() : String(row.updated_at),
        updatedBy: row.updated_by
      });
    }
    if (!row.principal_id || !row.capability) continue;
    const policyGrants = grants.get(key) ?? new Map<string, Set<PlatformProjectOntologyResourceCapability>>();
    const capabilities = policyGrants.get(row.principal_id) ?? new Set<PlatformProjectOntologyResourceCapability>();
    capabilities.add(row.capability);
    policyGrants.set(row.principal_id, capabilities);
    grants.set(key, policyGrants);
  }
  for (const [key, stored] of policies) {
    const policyGrants = grants.get(key);
    stored.policy.grants = policyGrants
      ? [...policyGrants].map(([principalId, capabilities]) => ({ principalId, capabilities: [...capabilities] }))
      : [];
  }
  return [...policies.values()];
}

export class PostgresPlatformProjectResourcePersistence implements PlatformProjectResourcePersistence {
  constructor(
    private readonly pool: pg.Pool,
    private readonly ready: () => Promise<void>
  ) {}

  async withReadConnection<T>(scope: PlatformTenantScope, read: () => Promise<T>): Promise<T> {
    await this.ready();
    return withPostgresTenantQueryContext(this.pool, scope, read);
  }

  withFreshAuthorityMetadata<T>(request: ProjectAuthorityMetadataPersistenceRequest, read: () => Promise<T>): Promise<T> {
    return runProjectAuthorityMetadata(this, request, read);
  }

  async supportsOntologyResourceAccessPolicies(): Promise<boolean> {
    await this.ready();
    const result = await this.pool.query<{ available: boolean }>(
      "select to_regclass('platform_project_ontology_resource_access_policies') is not null as available"
    );
    return result.rows[0]?.available === true;
  }

  async getOntologyResourceAccessPolicies(
    namespace: string,
    projectId: string,
    targets: readonly PlatformProjectOntologyResourceAccessTarget[],
    tenantScope: PlatformTenantScope = {}
  ): Promise<PlatformProjectOntologyResourceAccessStoredPolicy[]> {
    await this.ready();
    if (targets.length > ONTOLOGY_RESOURCE_ACCESS_TARGET_LIMIT) {
      throw new Error(`ontology resource access target limit exceeded (${ONTOLOGY_RESOURCE_ACCESS_TARGET_LIMIT})`);
    }
    const tenant = platformTenantScope(tenantScope);
    if (!targets.length) {
      const count = await queryPostgresTenant<{ policies: string | number }>(
        this.pool,
        tenant,
        `select count(*) as policies
         from platform_project_ontology_resource_access_policies
         where organization_id = $1 and space_id = $2 and namespace = $3 and project_id = $4`,
        [tenant.organizationId, tenant.spaceId, namespace, projectId]
      );
      if (Number(count.rows[0]?.policies ?? 0) > ONTOLOGY_RESOURCE_ACCESS_TARGET_LIMIT) {
        throw new Error(`ontology resource access policy read limit exceeded (${ONTOLOGY_RESOURCE_ACCESS_TARGET_LIMIT})`);
      }
      const all = await queryPostgresTenant<PostgresOntologyResourceAccessRow>(
        this.pool,
        tenant,
        `select policy.resource_kind,
                policy.resource_id,
                policy.inheritance,
                policy.revision,
                policy.updated_at,
                policy.updated_by,
                grant_row.principal_id,
                grant_row.capability
         from platform_project_ontology_resource_access_policies policy
         left join platform_project_ontology_resource_access_grants grant_row
           on grant_row.organization_id = policy.organization_id
          and grant_row.space_id = policy.space_id
          and grant_row.namespace = policy.namespace
          and grant_row.project_id = policy.project_id
          and grant_row.resource_kind = policy.resource_kind
          and grant_row.resource_id_key = policy.resource_id_key
         where policy.organization_id = $1 and policy.space_id = $2 and policy.namespace = $3
           and policy.project_id = $4
         order by policy.resource_kind, policy.resource_id, grant_row.principal_id, grant_row.capability`,
        [tenant.organizationId, tenant.spaceId, namespace, projectId]
      );
      return postgresOntologyResourceAccessPolicies(all.rows);
    }
    const requested = serializedPostgresJsonbValue(
      targets.map((target) => ({
        resource_kind: target.resourceKind,
        resource_id_key: target.resourceId.trim().toLowerCase()
      })),
      { valueLabel: `ontology resource access targets ${projectId}` }
    );
    const result = await queryPostgresTenant<PostgresOntologyResourceAccessRow>(
      this.pool,
      tenant,
      `with requested as (
         select distinct candidate.resource_kind, candidate.resource_id_key
         from jsonb_to_recordset($5::jsonb) as candidate(resource_kind text, resource_id_key text)
       )
       select policy.resource_kind,
              policy.resource_id,
              policy.inheritance,
              policy.revision,
              policy.updated_at,
              policy.updated_by,
              grant_row.principal_id,
              grant_row.capability
       from requested
       join platform_project_ontology_resource_access_policies policy
         on policy.organization_id = $1 and policy.space_id = $2 and policy.namespace = $3
        and policy.project_id = $4
        and policy.resource_kind = requested.resource_kind
        and policy.resource_id_key = requested.resource_id_key
       left join platform_project_ontology_resource_access_grants grant_row
         on grant_row.organization_id = policy.organization_id
        and grant_row.space_id = policy.space_id
        and grant_row.namespace = policy.namespace
        and grant_row.project_id = policy.project_id
        and grant_row.resource_kind = policy.resource_kind
        and grant_row.resource_id_key = policy.resource_id_key
       order by policy.resource_kind, policy.resource_id, grant_row.principal_id, grant_row.capability`,
      [tenant.organizationId, tenant.spaceId, namespace, projectId, requested.json]
    );
    return postgresOntologyResourceAccessPolicies(result.rows);
  }

  async getProject(
    namespace: string,
    projectId: string,
    tenantScope: PlatformTenantScope = {}
  ): Promise<PlatformProjectRecord | null> {
    return readProjectAuthorityMetadata(this, namespace, projectId, tenantScope, undefined, async capturedTenant => {
    await this.ready();
    const tenant = platformTenantScope(capturedTenant ?? tenantScope);
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select payload
       from platform_projects
       where organization_id = $1 and space_id = $2 and namespace = $3 and project_id = $4`,
      [tenant.organizationId, tenant.spaceId, namespace, projectId]
    );
    return (result.rows[0]?.payload as PlatformProjectRecord | undefined) ?? null;
    });
  }

  async listProjects(
    namespace: string,
    filters: PlatformProjectListFilters = {},
    tenantScope: PlatformTenantScope = {}
  ): Promise<PlatformProjectRecord[]> {
    await this.ready();
    const limit = boundedLimit(filters.limit ?? 100, 100, PROJECT_RESOURCE_SEARCH_LIMIT_MAX);
    const tenant = platformTenantScope(tenantScope);
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, namespace];
    const where = ["organization_id = $1", "space_id = $2", "namespace = $3"];
    if (filters.status) {
      params.push(filters.status);
      where.push(`status = $${params.length}`);
    } else {
      where.push("status not in ('archived', 'deleted')");
    }
    const cursor = filters.cursor ? decodeProjectCursor(filters.cursor) : undefined;
    if (cursor) {
      const cursorParamStart = params.length + 1;
      params.push(cursor.updatedAt, cursor.projectId);
      where.push(`(updated_at, project_id) < ($${cursorParamStart}::timestamptz, $${cursorParamStart + 1})`);
    }
    params.push(limit);
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select payload
       from platform_projects
       where ${where.join(" and ")}
       order by updated_at desc, project_id desc
       limit $${params.length}`,
      params
    );
    return result.rows.map((row) => row.payload as PlatformProjectRecord);
  }

  async getResource(
    namespace: string,
    projectId: string,
    resourceId: string,
    tenantScope: PlatformTenantScope = {}
  ): Promise<PlatformProjectResourceRecord | null> {
    return readProjectAuthorityMetadata(this, namespace, projectId, tenantScope, resourceId, async capturedTenant => {
    await this.ready();
    const tenant = platformTenantScope(capturedTenant ?? tenantScope);
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select payload
       from platform_project_resource_read_model
       where organization_id = $1 and space_id = $2 and namespace = $3 and project_id = $4 and resource_id = $5`,
      [tenant.organizationId, tenant.spaceId, namespace, projectId, resourceId]
    );
    return (result.rows[0]?.payload as PlatformProjectResourceRecord | undefined) ?? null;
    });
  }

  async listResources(
    namespace: string,
    projectId: string,
    filters: PlatformProjectResourceListFilters = {},
    tenantScope: PlatformTenantScope = {}
  ): Promise<PlatformProjectResourceRecord[]> {
    await this.ready();
    const limit = boundedLimit(filters.limit ?? 100, 100, PROJECT_RESOURCE_SEARCH_LIMIT_MAX + 1);
    const tenant = platformTenantScope(tenantScope);
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, namespace, projectId];
    const where = ["organization_id = $1", "space_id = $2", "namespace = $3", "project_id = $4"];
    where.push(...projectResourceReadAccessSql(filters.excludedResources, params));
    if (filters.status) {
      params.push(filters.status);
      where.push(`status = $${params.length}`);
    }
    if (filters.resourceType) {
      params.push(filters.resourceType);
      where.push(`resource_type = $${params.length}`);
    }
    if (filters.placement) {
      params.push(filters.placement);
      where.push(`placement = $${params.length}`);
    }
    if (filters.referenceKind) {
      params.push(filters.referenceKind);
      where.push(`reference_kind = $${params.length}`);
    }
    const cursor = filters.cursor ? decodeProjectResourceCursor(filters.cursor) : undefined;
    if (cursor) {
      const cursorParamStart = params.length + 1;
      params.push(cursor.updatedAt, cursor.resourceId);
      where.push(`(updated_at, resource_id) < ($${cursorParamStart}::timestamptz, $${cursorParamStart + 1})`);
    }
    const directoryRead = filters.readShape === "directory";
    const metadataKeys = filters.metadataKeys?.filter((key) => key.trim());
    const omitPayloadKeys = filters.omitPayloadKeys?.filter((key) => key.trim());
    let payloadSelection = directoryRead ? "directory_payload" : "payload";
    const payloadKeysToRemove = Array.from(new Set([
      ...(omitPayloadKeys ?? []),
      ...(metadataKeys ? ["metadata"] : [])
    ]));
    if (!directoryRead && payloadKeysToRemove.length) {
      params.push(payloadKeysToRemove);
      const strippedPayload = `(payload - $${params.length}::text[])`;
      if (metadataKeys) {
        params.push(metadataKeys);
        payloadSelection = `${strippedPayload} || jsonb_build_object(
          'metadata',
          coalesce(
            (
              select jsonb_object_agg(metadata_entry.key, metadata_entry.value)
              from jsonb_each(coalesce(payload -> 'metadata', '{}'::jsonb)) as metadata_entry
              where metadata_entry.key = any($${params.length}::text[])
            ),
            '{}'::jsonb
          )
        )`;
      } else {
        payloadSelection = strippedPayload;
      }
    }
    params.push(limit);
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select ${payloadSelection} as payload
       from ${directoryRead ? "platform_project_resource_search_projection" : "platform_project_resource_read_model"}
       where ${where.join(" and ")}
       order by updated_at desc, resource_id desc
       limit $${params.length}`,
      params
    );
    return result.rows.map((row) => row.payload as PlatformProjectResourceRecord);
  }

  async searchResources(
    namespace: string,
    filters: PlatformProjectResourceSearchFilters = {},
    tenantScope: PlatformTenantScope = {}
  ): Promise<PlatformProjectResourceRecord[]> {
    await this.ready();
    const query = filters.query?.trim() ?? "";
    const projectIds = Array.isArray(filters.projectIds) ? normalizedPostgresProjectIds(filters.projectIds) : undefined;
    if (!filters.projectId && projectIds && !projectIds.length) return [];
    if (!query && filters.projectId && !projectIds && filters.limitPerProject === undefined) {
      return this.listResources(namespace, filters.projectId, filters, tenantScope);
    }
    const limitPerProject = filters.limitPerProject === undefined
      ? undefined
      : boundedLimit(filters.limitPerProject, PROJECT_RESOURCE_SEARCH_LIMIT_MAX, PROJECT_RESOURCE_SEARCH_LIMIT_MAX);
    const defaultLimit = limitPerProject && projectIds
      ? limitPerProject * projectIds.length
      : 50;
    const limit = boundedLimit(
      filters.limit ?? defaultLimit,
      defaultLimit,
      limitPerProject ? PROJECT_RESOURCE_BATCHED_SEARCH_LIMIT_MAX : PROJECT_RESOURCE_SEARCH_LIMIT_MAX
    );
    const inferredLimitPerProject = projectIds
      ? limitPerProject ?? boundedLimit(
        Math.max(Math.ceil(limit / projectIds.length), Math.min(limit, 200)),
        50,
        PROJECT_RESOURCE_SEARCH_LIMIT_MAX
      )
      : undefined;
    const tenant = platformTenantScope(tenantScope);
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, namespace];
    const where = ["organization_id = $1", "space_id = $2", "namespace = $3"];
    const lateralWhere = ["organization_id = $1", "space_id = $2", "namespace = $3", "project_id = requested_project.project_id"];
    const resourceReadAccessWhere = projectResourceReadAccessSql(filters.excludedResources, params);
    where.push(...resourceReadAccessWhere);
    lateralWhere.push(...resourceReadAccessWhere);
    let projectIdsParam = "";
    if (filters.projectId) {
      params.push(filters.projectId);
      where.push(`project_id = $${params.length}`);
    } else if (projectIds) {
      params.push(projectIds);
      projectIdsParam = `$${params.length}`;
      where.push(`project_id = any(${projectIdsParam}::text[])`);
    }
    if (filters.resourceType) {
      params.push(filters.resourceType);
      const resourceTypeFilter = `resource_type = $${params.length}`;
      where.push(resourceTypeFilter);
      lateralWhere.push(resourceTypeFilter);
    }
    if (filters.placement) {
      params.push(filters.placement);
      const placementFilter = `placement = $${params.length}`;
      where.push(placementFilter);
      lateralWhere.push(placementFilter);
    }
    if (filters.referenceKind) {
      params.push(filters.referenceKind);
      const referenceKindFilter = `reference_kind = $${params.length}`;
      where.push(referenceKindFilter);
      lateralWhere.push(referenceKindFilter);
    }
    if (query) {
      const searchWhere: string[] = [...where];
      const lateralSearchWhere: string[] = [...lateralWhere];
      if (filters.status) {
        params.push(filters.status);
        const statusFilter = `status = $${params.length}`;
        searchWhere.push(statusFilter);
        lateralSearchWhere.push(statusFilter);
      } else {
        searchWhere.push("status not in ('archived', 'deleted')");
        lateralSearchWhere.push("status not in ('archived', 'deleted')");
      }
      params.push(`%${escapePostgresLikePattern(query.toLowerCase())}%`);
      const searchParamIndex = params.length;
      const searchPatternParam = `$${searchParamIndex}`;
      if (projectIdsParam && inferredLimitPerProject) {
        const omitPayloadKeysParam = filters.readShape === "directory"
          ? undefined
          : pushPayloadKeysParam(params, filters.omitPayloadKeys);
        const limitPerProjectParam = pushLimitParam(params, inferredLimitPerProject);
        params.push(limit);
        const limitParam = `$${params.length}`;
        const result = await queryPostgresTenant(
          this.pool,
          tenant,
          projectResourceSearchLateralSql(
            projectIdsParam,
            lateralSearchWhere,
            limitPerProjectParam,
            limitParam,
            omitPayloadKeysParam,
            filters.readShape,
            searchPatternParam
          ),
          params
        );
        return result.rows.map((row) => row.payload as PlatformProjectResourceRecord);
      }
      params.push(limit);
      const limitParam = `$${params.length}`;
      const omitPayloadKeysParam = filters.readShape === "directory"
        ? undefined
        : pushPayloadKeysParam(params, filters.omitPayloadKeys);
      const selectPayloadSql = projectResourceSearchPayloadSql([], limitParam, omitPayloadKeysParam, filters.readShape);
      const result = await queryPostgresTenant(
        this.pool,
        tenant,
        `with matched_resources as materialized (
           select organization_id, space_id, namespace, project_id, resource_type, status,
                  kernel_resource_id, directory_payload, updated_at, resource_id
           from platform_search_project_resource_candidates_like($3, ${searchPatternParam})
           where ${searchWhere.join(" and ")}
         )
         ${selectPayloadSql}`,
        params
      );
      return result.rows.map((row) => row.payload as PlatformProjectResourceRecord);
    }
    if (filters.status) {
      params.push(filters.status);
      const statusFilter = `status = $${params.length}`;
      where.push(statusFilter);
      lateralWhere.push(statusFilter);
    } else {
      where.push("status not in ('archived', 'deleted')");
      lateralWhere.push("status not in ('archived', 'deleted')");
    }
    if (projectIdsParam && inferredLimitPerProject) {
      const omitPayloadKeysParam = filters.readShape === "directory"
        ? undefined
        : pushPayloadKeysParam(params, filters.omitPayloadKeys);
      const limitPerProjectParam = pushLimitParam(params, inferredLimitPerProject);
      params.push(limit);
      const limitParam = `$${params.length}`;
      const result = await queryPostgresTenant(
        this.pool,
        tenant,
        projectResourceSearchLateralSql(
          projectIdsParam,
          lateralWhere,
          limitPerProjectParam,
          limitParam,
          omitPayloadKeysParam,
          filters.readShape
        ),
        params
      );
      return result.rows.map((row) => row.payload as PlatformProjectResourceRecord);
    }
    params.push(limit);
    const limitParam = `$${params.length}`;
    const omitPayloadKeysParam = filters.readShape === "directory"
      ? undefined
      : pushPayloadKeysParam(params, filters.omitPayloadKeys);
    const selectPayloadSql = projectResourceSearchPayloadSql([], limitParam, omitPayloadKeysParam, filters.readShape);
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `with matched_resources as materialized (
         select organization_id, space_id, namespace, project_id, kernel_resource_id,
                directory_payload, updated_at, resource_id
         from platform_project_resource_search_projection
         where ${where.join(" and ")}
       )
       ${selectPayloadSql}`,
      params
    );
    return result.rows.map((row) => row.payload as PlatformProjectResourceRecord);
  }
}

function pushLimitParam(params: unknown[], value: number): string {
  params.push(value);
  return `$${params.length}`;
}

function pushPayloadKeysParam(params: unknown[], keys: readonly string[] | undefined): string | undefined {
  const normalizedKeys = Array.from(new Set((keys ?? []).map((key) => key.trim()).filter(Boolean)));
  if (!normalizedKeys.length) return undefined;
  params.push(normalizedKeys);
  return `$${params.length}::text[]`;
}

function projectResourceSearchPayloadSql(
  where: string[],
  limitParam: string,
  omitPayloadKeysParam?: string,
  readShape?: "directory"
): string {
  const whereSql = where.length ? `where ${where.join(" and ")}` : "";
  if (readShape === "directory") {
    return `select matched.directory_payload as payload
       from matched_resources matched
       ${whereSql}
       order by matched.updated_at desc, matched.resource_id desc
       limit ${limitParam}`;
  }
  const payload = omitPayloadKeysParam
    ? `(canonical.body - ${omitPayloadKeysParam})`
    : "canonical.body";
  return `select ${payload} as payload
       from matched_resources matched
       join platform_resources canonical
         on canonical.organization_id = matched.organization_id
        and canonical.space_id = matched.space_id
        and canonical.namespace = matched.namespace
        and canonical.resource_id = matched.kernel_resource_id
        and canonical.kind_id = '${PROJECT_RESOURCE_KERNEL_KIND}'
       ${whereSql}
       order by matched.updated_at desc, matched.resource_id desc
       limit ${limitParam}`;
}

function projectResourceSearchLateralSql(
  projectIdsParam: string,
  where: string[],
  limitPerProjectParam: string,
  limitParam: string,
  omitPayloadKeysParam?: string,
  readShape?: "directory",
  searchPatternParam?: string
): string {
  if (searchPatternParam) {
    if (readShape === "directory") {
      return `select matched.directory_payload as payload
       from unnest(${projectIdsParam}::text[]) as requested_project(project_id)
       cross join lateral (
         select candidates.directory_payload, candidates.updated_at, candidates.resource_id
         from platform_search_project_resource_candidates_like($3, ${searchPatternParam}) candidates
         where ${where.join(" and ")}
         order by candidates.updated_at desc, candidates.resource_id desc
         limit ${limitPerProjectParam}
       ) matched
       order by matched.updated_at desc, matched.resource_id desc
       limit ${limitParam}`;
    }
    const payload = omitPayloadKeysParam
      ? `(canonical.body - ${omitPayloadKeysParam})`
      : "canonical.body";
    return `select matched.payload as payload
       from unnest(${projectIdsParam}::text[]) as requested_project(project_id)
       cross join lateral (
         select ${payload} as payload, candidates.updated_at, candidates.resource_id
         from (
           select organization_id, space_id, namespace, kernel_resource_id, updated_at, resource_id
           from platform_search_project_resource_candidates_like($3, ${searchPatternParam})
           where ${where.join(" and ")}
           order by updated_at desc, resource_id desc
           limit ${limitPerProjectParam}
         ) candidates
         join platform_resources canonical
           on canonical.organization_id = candidates.organization_id
          and canonical.space_id = candidates.space_id
          and canonical.namespace = candidates.namespace
          and canonical.resource_id = candidates.kernel_resource_id
          and canonical.kind_id = '${PROJECT_RESOURCE_KERNEL_KIND}'
       ) matched
       order by matched.updated_at desc, matched.resource_id desc
       limit ${limitParam}`;
  }
  if (readShape === "directory") {
    return `select matched.directory_payload as payload
       from unnest(${projectIdsParam}::text[]) as requested_project(project_id)
       cross join lateral (
         select directory_payload, updated_at, resource_id
         from platform_project_resource_search_projection
         where ${where.join(" and ")}
         order by updated_at desc, resource_id desc
         limit ${limitPerProjectParam}
       ) matched
       order by matched.updated_at desc, matched.resource_id desc
       limit ${limitParam}`;
  }
  const payload = omitPayloadKeysParam
    ? `(matched.payload - ${omitPayloadKeysParam})`
    : "matched.payload";
  return `select ${payload} as payload
       from unnest(${projectIdsParam}::text[]) as requested_project(project_id)
       cross join lateral (
         select payload, updated_at, resource_id
         from platform_project_resource_read_model
         where ${where.join(" and ")}
         order by updated_at desc, resource_id desc
         limit ${limitPerProjectParam}
       ) matched
       order by matched.updated_at desc, matched.resource_id desc
       limit ${limitParam}`;
}

function normalizedPostgresProjectIds(projectIds: readonly string[]): string[] {
  return [...new Set(projectIds
    .map((projectId) => projectId.trim())
    .filter(Boolean)
  )];
}
