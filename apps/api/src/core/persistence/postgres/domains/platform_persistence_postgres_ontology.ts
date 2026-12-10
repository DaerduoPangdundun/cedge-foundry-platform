import pg from "pg";
import type {
  PlatformOntologyDefinitionClearOperation,
  PlatformOntologyDefinitionPersistence,
  PlatformOntologyDefinitionProjection,
  PlatformOntologyDefinitionPublishedCursor,
  PlatformOntologyDefinitionReplaceOperation,
  PlatformOntologyHealthObservationsReplaceOperation,
  PlatformOntologyHealthResolutionTarget,
  PlatformOntologyPublishedSourceMappingBinding,
  PlatformOntologyVersionActivateOperation,
  PlatformOntologyVersionReadScope,
  PlatformOntologyVersionRecord
} from "../../../../ontology/storage/platform_ontology_definition_persistence.js";
import { ontologyDefinitionScopeIdentity } from "../../../../ontology/storage/platform_ontology_definition_persistence.js";
import type { OntologyHealthReadOptions, OntologyHealthReadPage } from "../../../../ontology/storage/platform_ontology_health_read.js";
import type { OntologyActiveVersion, OntologyHealthObservation } from "#shared/ontology";
import type {
  PlatformObjectSecurityReferenceUsageResponse,
  PlatformObjectSecurityReferenceValidationRequest
} from "#shared/identity";
import { platformTenantScope, type PlatformTenantScope } from "../../../../platform/tenancy/platform_tenant_scope.js";
import { PlatformPersistenceConflictError } from "../../platform_persistence_helpers.js";
import {
  boundedLimit,
  iso
} from "../platform_persistence_postgres_model.js";
import {
  serializedPostgresJsonbBatches,
  serializedPostgresJsonbValue
} from "../platform_persistence_postgres_jsonb_batches.js";
import {
  queryPostgresTenant,
  setPostgresTenantContext
} from "../platform_persistence_postgres_tenant.js";
import {
  getPostgresOntologyHealthObservation, pagePostgresOntologyHealth, postgresOntologyHealthObservation
} from "./platform_persistence_postgres_ontology_health.js";

export async function replacePostgresOntologyDefinitionProjections(
  client: pg.PoolClient,
  operation: PlatformOntologyDefinitionReplaceOperation
): Promise<void> {
  const tenant = await setPostgresTenantContext(client, operation);
  await client.query(
    `delete from platform_ontology_definitions
     where organization_id = $1 and space_id = $2 and namespace = $3 and status = $4 and draft_id = $5 and published_version = $6`,
    [tenant.organizationId, tenant.spaceId, operation.namespace, operation.status, operation.draftId, operation.publishedVersion]
  );
  for (const batch of serializedPostgresJsonbBatches(operation.definitions, (definition) => {
    const [projectId, resourceId, resourceType] = ontologyDefinitionScopeIdentity(definition);
    return {
      definition_type: definition.definitionType,
      definition_id: definition.definitionId,
      project_id: projectId || null,
      resource_id: resourceId || null,
      resource_type: resourceType || null,
      resource_name: definition.resourceName ?? definition.projectBinding?.resourceName ?? null,
      payload: definition.payload
    };
  }, { rowLabel: (row) => `${row.definition_type}:${row.definition_id}` })) {
    await client.query(
      `insert into platform_ontology_definitions
        (organization_id, space_id, namespace, status, definition_type, definition_id, draft_id, source_kind, title,
         published_version, published_at, updated_at, project_id, resource_id, resource_type, resource_name, payload)
       select $1, $2, $3, $4, rows.definition_type, rows.definition_id, $5, $6, $7, $8, $9::timestamptz,
              $10::timestamptz, rows.project_id, rows.resource_id, rows.resource_type, rows.resource_name, rows.payload
       from jsonb_to_recordset($11::jsonb) as rows(
         definition_type text,
         definition_id text,
         project_id text,
         resource_id text,
         resource_type text,
         resource_name text,
         payload jsonb
       )
       on conflict (organization_id, space_id, namespace, status, draft_id, published_version, definition_type, definition_id, definition_scope)
       do update set source_kind = excluded.source_kind,
                     title = excluded.title,
                     published_at = excluded.published_at,
                     updated_at = excluded.updated_at,
                     project_id = excluded.project_id,
                     resource_id = excluded.resource_id,
                     resource_type = excluded.resource_type,
                     resource_name = excluded.resource_name,
                     payload = excluded.payload`,
      [
        tenant.organizationId,
        tenant.spaceId,
        operation.namespace,
        operation.status,
        operation.draftId,
        operation.sourceKind,
        operation.title,
        operation.publishedVersion,
        operation.publishedAt,
        operation.updatedAt,
        batch.json
      ]
    );
  }
  await refreshPostgresOntologyDefinitionSummary(client, tenant, operation.namespace, operation.status);
}

export async function clearPostgresOntologyDefinitionProjections(
  client: pg.PoolClient,
  operation: PlatformOntologyDefinitionClearOperation
): Promise<void> {
  const tenant = await setPostgresTenantContext(client, operation);
  await client.query(
    `delete from platform_ontology_definitions
     where organization_id = $1 and space_id = $2 and namespace = $3 and status = $4`,
    [tenant.organizationId, tenant.spaceId, operation.namespace, operation.status]
  );
  await refreshPostgresOntologyDefinitionSummary(client, tenant, operation.namespace, operation.status);
}

/** The caller's write transaction rolls back the version insert if activation fails. */
export async function activatePostgresOntologyVersion(
  client: pg.PoolClient,
  operation: PlatformOntologyVersionActivateOperation
): Promise<void> {
  const { version, activation, namespace } = operation;
  const parentVersionId = version.parentVersionId ?? null;
  if (activation.versionId !== version.versionId || (activation.previousVersionId ?? null) !== parentVersionId) {
    throw new Error("ontology activation pointer must match the version and its parent");
  }
  const tenant = await setPostgresTenantContext(client, operation);
  const scopeParams = [tenant.organizationId, tenant.spaceId, namespace];
  const active = await client.query<{ version_id: string }>(
    `select version_id
       from platform_ontology_active_versions
      where organization_id = $1 and space_id = $2 and namespace = $3
      for update`,
    scopeParams
  );
  const currentVersionId = active.rows[0]?.version_id ?? null;
  if (currentVersionId !== parentVersionId) {
    throw new PlatformPersistenceConflictError(
      `ontology active version changed: expected ${parentVersionId ?? "none"}, received ${currentVersionId ?? "none"}`
    );
  }
  const inserted = await client.query(
    `insert into platform_ontology_versions
       (organization_id, space_id, namespace, version_id, parent_version_id, registry_base_version, content_hash,
        working_state_id, working_state_revision, published_at, published_by, affected_resources, definition_count,
        source_mapping_ids, change_set, publish_receipt_id)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::timestamptz, $11, $12::jsonb, $13, $14::text[], $15::jsonb, $16)
     on conflict do nothing`,
    [
      ...scopeParams,
      version.versionId,
      parentVersionId,
      version.registryBaseVersion,
      version.contentHash,
      version.workingStateId,
      version.workingStateRevision,
      version.publishedAt,
      version.publishedBy,
      serializedPostgresJsonbValue(version.affectedResources, { valueLabel: "Ontology affected resources" }).json,
      version.definitionCount,
      version.sourceMappingIds,
      serializedPostgresJsonbValue(version.changeSet, { valueLabel: "Ontology change set" }).json,
      version.publishReceiptId ?? null
    ]
  );
  if (inserted.rowCount === 0) {
    const existing = await client.query(
      `select parent_version_id, content_hash, working_state_id, working_state_revision
         from platform_ontology_versions
        where organization_id = $1 and space_id = $2 and namespace = $3 and version_id = $4`,
      [...scopeParams, version.versionId]
    );
    const row = existing.rows[0];
    if (!row) {
      throw new PlatformPersistenceConflictError("ontology working state revision already has a version");
    }
    if ((row.parent_version_id ?? null) !== parentVersionId
      || String(row.content_hash) !== version.contentHash || String(row.working_state_id) !== version.workingStateId
      || Number(row.working_state_revision) !== version.workingStateRevision) {
      throw new Error(`immutable ontology version collision: ${version.versionId}`);
    }
  }
  const activationParams = [...scopeParams, version.versionId, parentVersionId, activation.activatedAt, activation.activatedBy];
  // Concurrent first activations arbitrate on the pointer's unique key.
  const advanced = parentVersionId === null
    ? await client.query(
      `insert into platform_ontology_active_versions
         (organization_id, space_id, namespace, version_id, previous_version_id, activated_at, activated_by, updated_at)
       values ($1, $2, $3, $4, $5, $6::timestamptz, $7, now())
       on conflict (organization_id, space_id, namespace) do nothing`,
      activationParams
    )
    : await client.query(
      `update platform_ontology_active_versions
          set version_id = $4, previous_version_id = $5, activated_at = $6::timestamptz, activated_by = $7, updated_at = now()
        where organization_id = $1 and space_id = $2 and namespace = $3 and version_id = $5`,
      activationParams
    );
  if (advanced.rowCount !== 1) {
    throw new PlatformPersistenceConflictError(`ontology active version changed before activation (expected ${parentVersionId ?? "none"})`);
  }
}

export async function replacePostgresOntologyHealthObservations(
  client: pg.PoolClient,
  operation: PlatformOntologyHealthObservationsReplaceOperation
): Promise<void> {
  const tenant = await setPostgresTenantContext(client, operation);
  const resolution = operation.resolution;
  const targets = resolution?.resources;
  if (targets?.length !== 0 && resolution?.codes.length !== 0) {
    await stagePostgresOntologyHealthActiveIssueIds(client, operation.observations);
    if (targets) await stagePostgresOntologyHealthResolutionTargets(client, targets);
    await client.query(
      `update platform_ontology_health_observations as issue
          set status = 'resolved', resolved_at = $4::timestamptz, updated_at = now()
        where issue.organization_id = $1 and issue.space_id = $2 and issue.namespace = $3
          and issue.status in ('open', 'acknowledged')
          and issue.last_observed_at <= $4::timestamptz
          ${resolution ? "and issue.code = any($5::text[]) and issue.resource_kind = any($6::text[])" : ""}
          ${targets ? `and exists (
            select 1 from pg_temp.platform_ontology_health_resolution_targets target
            where target.resource_kind = issue.resource_kind and target.resource_id = issue.resource_id
              and target.resource_scope is not distinct from issue.resource_scope
              and not (issue.code = any(target.except_codes))
          )` : ""}
          and not exists (
            select 1 from pg_temp.platform_ontology_health_active_issue_ids active_issue
            where active_issue.issue_id = issue.issue_id
          )`,
      [tenant.organizationId, tenant.spaceId, operation.namespace, operation.evaluatedAt,
        ...(resolution ? [resolution.codes, resolution.resourceKinds] : [])]
    );
  }
  for (const batch of serializedPostgresJsonbBatches(operation.observations, (observation) => ({
    issue_id: observation.issueId,
    code: observation.code,
    detail: observation.detail,
    resource_id: observation.resourceId,
    resource_kind: observation.resourceKind,
    resource_scope: observation.resourceScope ?? null,
    severity: observation.severity,
    blocks_publication: observation.blocksPublication,
    evidence: observation.evidence,
    status: observation.status,
    first_observed_at: observation.firstObservedAt,
    last_observed_at: observation.lastObservedAt,
    occurrence_count: observation.occurrenceCount,
    ontology_version_id: observation.ontologyVersionId ?? operation.activeVersionId ?? null,
    owner: observation.owner ?? null,
    remediation: observation.remediation ?? null,
    resolved_at: observation.resolvedAt ?? null,
    resolved_by: observation.resolvedBy ?? null
  }), { maxRows: 1000, rowLabel: (row) => row.issue_id })) {
    await client.query(
      `insert into platform_ontology_health_observations
        (organization_id, space_id, namespace, issue_id, code, detail, resource_id, resource_kind, resource_scope, severity,
         blocks_publication, evidence, status, first_observed_at, last_observed_at, occurrence_count,
         ontology_version_id, owner, remediation, resolved_at, resolved_by, updated_at)
       select $1, $2, $3, rows.issue_id, rows.code, rows.detail, rows.resource_id, rows.resource_kind, rows.resource_scope, rows.severity,
              rows.blocks_publication, rows.evidence, rows.status, rows.first_observed_at::timestamptz,
              rows.last_observed_at::timestamptz, rows.occurrence_count, rows.ontology_version_id, rows.owner,
              rows.remediation, rows.resolved_at::timestamptz, rows.resolved_by, now()
         from jsonb_to_recordset($4::jsonb) as rows(
           issue_id text, code text, detail text, resource_id text, resource_kind text, resource_scope jsonb, severity text,
           blocks_publication boolean, evidence jsonb, status text, first_observed_at text, last_observed_at text,
           occurrence_count integer, ontology_version_id text, owner text, remediation text, resolved_at text, resolved_by text
         )
       on conflict (organization_id, space_id, namespace, issue_id)
       do update set code = excluded.code,
                     detail = excluded.detail,
                     resource_id = excluded.resource_id,
                     resource_kind = excluded.resource_kind,
                     resource_scope = excluded.resource_scope,
                     severity = excluded.severity,
                     blocks_publication = excluded.blocks_publication,
                     evidence = excluded.evidence,
                     status = case
                       when platform_ontology_health_observations.status = 'waived' then 'waived'
                       when platform_ontology_health_observations.status = 'acknowledged' then 'acknowledged'
                       else 'open'
                     end,
                     first_observed_at = least(platform_ontology_health_observations.first_observed_at, excluded.first_observed_at),
                     last_observed_at = excluded.last_observed_at,
                     occurrence_count = platform_ontology_health_observations.occurrence_count + 1,
                     ontology_version_id = excluded.ontology_version_id,
                     owner = coalesce(excluded.owner, platform_ontology_health_observations.owner),
                     remediation = coalesce(excluded.remediation, platform_ontology_health_observations.remediation),
                     resolved_at = null,
                     resolved_by = null,
                     updated_at = now()
       where excluded.last_observed_at >= greatest(
         platform_ontology_health_observations.last_observed_at, platform_ontology_health_observations.resolved_at
       )`,
      [tenant.organizationId, tenant.spaceId, operation.namespace, batch.json]
    );
  }
}

async function stagePostgresOntologyHealthResolutionTargets(
  client: Pick<pg.PoolClient, "query">,
  targets: Iterable<PlatformOntologyHealthResolutionTarget>
): Promise<void> {
  await client.query(
    `create temporary table if not exists platform_ontology_health_resolution_targets (
       resource_kind text not null,
       resource_id text not null,
       resource_scope jsonb,
       except_codes text[] not null
     ) on commit preserve rows`
  );
  await client.query("truncate table pg_temp.platform_ontology_health_resolution_targets");
  for (const batch of serializedPostgresJsonbBatches(targets, (target) => ({
    resource_kind: target.resourceKind,
    resource_id: target.resourceId,
    resource_scope: target.resourceScope ?? null,
    except_codes: target.exceptCodes ?? []
  }), { rowLabel: (row) => row.resource_id })) {
    await client.query(
      `insert into pg_temp.platform_ontology_health_resolution_targets (resource_kind, resource_id, resource_scope, except_codes)
       select rows.resource_kind, rows.resource_id, rows.resource_scope, rows.except_codes
       from jsonb_to_recordset($1::jsonb) as rows(resource_kind text, resource_id text, resource_scope jsonb, except_codes text[])`,
      [batch.json]
    );
  }
}

async function stagePostgresOntologyHealthActiveIssueIds(
  client: Pick<pg.PoolClient, "query">,
  observations: Iterable<OntologyHealthObservation>
): Promise<void> {
  await client.query(
    `create temporary table if not exists platform_ontology_health_active_issue_ids (
       issue_id text primary key
     ) on commit preserve rows`
  );
  await client.query("truncate table pg_temp.platform_ontology_health_active_issue_ids");
  for (const batch of serializedPostgresJsonbBatches(observations, (observation) => ({
    issue_id: observation.issueId
  }), { maxRows: 1000, rowLabel: (row) => row.issue_id })) {
    await client.query(
      `insert into pg_temp.platform_ontology_health_active_issue_ids (issue_id)
       select rows.issue_id
       from jsonb_to_recordset($1::jsonb) as rows(issue_id text)
       on conflict (issue_id) do nothing`,
      [batch.json]
    );
  }
}

async function refreshPostgresOntologyDefinitionSummary(
  client: pg.PoolClient,
  tenant: { organizationId: string; spaceId: string },
  namespace: string,
  status: PlatformOntologyDefinitionReplaceOperation["status"]
): Promise<void> {
  await client.query(
    `delete from platform_ontology_definition_summary
     where organization_id = $1 and space_id = $2 and namespace = $3 and status = $4`,
    [tenant.organizationId, tenant.spaceId, namespace, status]
  );
  await client.query(
    `insert into platform_ontology_definition_summary
       (organization_id, space_id, namespace, status, definition_type, definitions, latest_published_at, refreshed_at)
     select organization_id,
            space_id,
            namespace,
            status,
            definition_type,
            count(*)::int as definitions,
            max(published_at) as latest_published_at,
            now() as refreshed_at
     from platform_ontology_definitions
     where organization_id = $1 and space_id = $2 and namespace = $3 and status = $4
     group by organization_id, space_id, namespace, status, definition_type`,
    [tenant.organizationId, tenant.spaceId, namespace, status]
  );
}

export class PostgresPlatformOntologyDefinitionPersistence implements PlatformOntologyDefinitionPersistence {
  constructor(
    private readonly pool: pg.Pool,
    private readonly ready: () => Promise<void>
  ) {}

  async listPublishedRevision(
    namespace: string,
    draftId: string,
    publishedVersion: string,
    tenantScope: PlatformTenantScope = {}
  ): Promise<PlatformOntologyDefinitionProjection[]> {
    const definitions: PlatformOntologyDefinitionProjection[] = [];
    const pageSize = 10000;
    let after: PlatformOntologyDefinitionPublishedCursor | undefined;
    for (;;) {
      const page = await this.listPublished(namespace, pageSize, tenantScope, after, undefined, { draftId, publishedVersion });
      definitions.push(...page);
      if (page.length < pageSize) return definitions;
      after = page.at(-1);
    }
  }

  async listPublished(
    namespace: string,
    limit = 2000,
    tenantScope: PlatformTenantScope = {},
    after?: PlatformOntologyDefinitionPublishedCursor,
    sourceMappingBindings?: readonly PlatformOntologyPublishedSourceMappingBinding[],
    revision?: { draftId: string; publishedVersion: string }
  ): Promise<PlatformOntologyDefinitionProjection[]> {
    if (sourceMappingBindings?.length === 0) return [];
    await this.ready();
    const bounded = boundedLimit(limit, 2000, 10000);
    const tenant = platformTenantScope(tenantScope);
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, namespace, bounded];
    if (after) params.push(after.publishedAt, after.draftId, after.publishedVersion, after.definitionType,
      after.definitionId, ontologyDefinitionScopeIdentity(after));
    const bindingParam = sourceMappingBindings ? params.length + 1 : undefined;
    if (sourceMappingBindings) {
      params.push(
        sourceMappingBindings.map(binding => binding.projectId),
        sourceMappingBindings.map(binding => binding.sourceId),
        sourceMappingBindings.map(binding => binding.sourceInstanceId ?? null),
        sourceMappingBindings.map(binding => binding.entityId),
        sourceMappingBindings.map(binding => binding.dataSourceId)
      );
    }
    const revisionParam = revision ? params.length + 1 : undefined;
    if (revision) params.push(revision.draftId, revision.publishedVersion);
    // Node's PostgreSQL timestamp parser truncates microseconds needed by the cursor.
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select namespace,
              status,
              definition_type,
              definition_id,
              draft_id,
              source_kind,
              title,
              published_version,
              published_at,
              updated_at,
              project_id,
              resource_id,
              resource_type,
              resource_name,
              payload,
              to_char(published_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as cursor_published_at
       from platform_ontology_definitions
       where organization_id = $1 and space_id = $2 and namespace = $3 and status = 'published'
         ${revisionParam ? `and draft_id = $${revisionParam} and published_version = $${revisionParam + 1}` : ""}
         ${after ? `and (published_at, draft_id, published_version, definition_type, definition_id,
           definition_scope) > ($5::timestamptz, $6, $7, $8, $9, $10::text[])` : ""}
         ${bindingParam ? `and definition_type = 'source_mapping'
           and exists (
             select 1
               from unnest($${bindingParam}::text[], $${bindingParam + 1}::text[], $${bindingParam + 2}::text[],
                           $${bindingParam + 3}::text[], $${bindingParam + 4}::text[])
                 as binding(project_id, source_id, source_instance_id, entity_id, data_source_id)
              where (platform_ontology_definitions.project_id is null
                     or platform_ontology_definitions.project_id = binding.project_id)
                and payload @> jsonb_build_object(
                  'status', 'active', 'promotion', jsonb_build_object('state', 'active'),
                  'sourceId', binding.source_id, 'entityId', binding.entity_id, 'dataSourceId', binding.data_source_id
                )
                and (nullif(payload ->> 'sourceInstanceId', '') is null
                     or payload ->> 'sourceInstanceId' = binding.source_instance_id)
           )` : ""}
       order by published_at, draft_id, published_version, definition_type, definition_id, definition_scope
       limit $4`,
      params
    );
    return result.rows.map((row) => ({
      namespace: String(row.namespace),
      status: "published",
      definitionType: String(row.definition_type) as PlatformOntologyDefinitionProjection["definitionType"],
      definitionId: String(row.definition_id),
      draftId: String(row.draft_id),
      sourceKind: String(row.source_kind) as PlatformOntologyDefinitionProjection["sourceKind"],
      title: String(row.title),
      publishedVersion: String(row.published_version),
      publishedAt: (row.cursor_published_at as string | undefined) ?? iso(row.published_at),
      updatedAt: iso(row.updated_at),
      ...(row.project_id ? { projectId: String(row.project_id) } : {}),
      ...(row.resource_id ? { resourceId: String(row.resource_id) } : {}),
      ...(row.resource_type ? { resourceType: String(row.resource_type) } : {}),
      ...(row.resource_name ? { resourceName: String(row.resource_name) } : {}),
      ...(row.project_id
        ? {
            projectBinding: {
              projectId: String(row.project_id),
              ...(row.resource_id ? { resourceId: String(row.resource_id) } : {}),
              ...(row.resource_type ? { resourceType: String(row.resource_type) } : {}),
              ...(row.resource_name ? { resourceName: String(row.resource_name) } : {})
            }
          }
        : {}),
      payload: row.payload as Record<string, unknown>
    }));
  }

  async objectSecurityReferenceUsage(
    namespace: string,
    request: PlatformObjectSecurityReferenceValidationRequest,
    tenantScope: PlatformTenantScope = {}
  ): Promise<PlatformObjectSecurityReferenceUsageResponse> {
    await this.ready();
    const tenant = platformTenantScope(tenantScope);
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `with latest_object_types as (
         select distinct on (coalesce(project_id, ''), definition_id)
                definition_id, project_id, payload
           from platform_ontology_definitions
          where organization_id = $1
            and space_id = $2
            and namespace = $3
            and status = 'published'
            and definition_type = 'object_type'
          order by coalesce(project_id, ''), definition_id,
                   published_at desc, updated_at desc, draft_id desc, published_version desc
       ), policies as (
         select definition_id, project_id, 'object'::text as layer, policy
           from latest_object_types
           cross join lateral jsonb_array_elements(
             case when jsonb_typeof(payload #> '{security,objectPolicies}') = 'array'
               then payload #> '{security,objectPolicies}' else '[]'::jsonb end
           ) policy
         union all
         select definition_id, project_id, 'property'::text as layer, policy
           from latest_object_types
           cross join lateral jsonb_array_elements(
             case when jsonb_typeof(payload #> '{security,propertyPolicies}') = 'array'
               then payload #> '{security,propertyPolicies}' else '[]'::jsonb end
           ) policy
       ), matches as (
         select definition_id, project_id, layer, policy ->> 'id' as policy_id
           from policies
          where policy ->> 'status' = 'ready'
            and (
              exists (
                select 1 from jsonb_array_elements_text(coalesce(policy #> '{principalRequirements,userIds}', '[]'::jsonb)) ref
                 where lower(ref) = any($4::text[])
              ) or exists (
                select 1 from jsonb_array_elements_text(coalesce(policy #> '{principalRequirements,groupIds}', '[]'::jsonb)) ref
                 where lower(ref) = any($5::text[])
              ) or exists (
                select 1 from jsonb_array_elements_text(coalesce(policy #> '{principalRequirements,roleIds}', '[]'::jsonb)) ref
                 where lower(ref) = any($6::text[])
              ) or exists (
                select 1 from jsonb_array_elements_text(coalesce(policy #> '{principalRequirements,permissionIds}', '[]'::jsonb)) ref
                 where lower(ref) = any($7::text[])
              )
            )
       ), totals as (
         select count(*)::int as total from matches
       ), samples as (
         select * from matches
          order by project_id nulls first, definition_id, layer, policy_id
          limit 20
       )
       select totals.total, samples.definition_id, samples.project_id, samples.layer, samples.policy_id
         from totals
         left join samples on true`,
      [
        tenant.organizationId,
        tenant.spaceId,
        namespace,
        request.userIds.map((value) => value.trim().toLowerCase()),
        request.groupIds.map((value) => value.trim().toLowerCase()),
        request.roleIds.map((value) => value.trim().toLowerCase()),
        request.permissionIds.map((value) => value.trim().toLowerCase())
      ]
    );
    return {
      total: Number(result.rows[0]?.total ?? 0),
      usages: result.rows
        .filter((row) => row.definition_id && row.policy_id)
        .map((row) => ({
          objectTypeId: String(row.definition_id),
          policyId: String(row.policy_id),
          layer: String(row.layer) as "object" | "property",
          ...(row.project_id ? { projectId: String(row.project_id) } : {})
        }))
    };
  }

  async getActiveVersion(namespace: string, tenantScope: PlatformTenantScope = {}): Promise<OntologyActiveVersion | null> {
    await this.ready();
    const tenant = platformTenantScope(tenantScope);
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select version_id, previous_version_id, activated_at, activated_by
         from platform_ontology_active_versions
        where organization_id = $1 and space_id = $2 and namespace = $3`,
      [tenant.organizationId, tenant.spaceId, namespace]
    );
    const row = result.rows[0];
    return row ? {
      versionId: String(row.version_id),
      ...(row.previous_version_id ? { previousVersionId: String(row.previous_version_id) } : {}),
      activatedAt: iso(row.activated_at),
      activatedBy: String(row.activated_by)
    } : null;
  }

  async listVersions(
    namespace: string,
    limit = 100,
    tenantScope: PlatformTenantScope = {},
    scope?: PlatformOntologyVersionReadScope
  ): Promise<PlatformOntologyVersionRecord[]> {
    await this.ready();
    const tenant = platformTenantScope(tenantScope);
    const bounded = boundedLimit(limit, 100, 1000);
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, namespace, bounded];
    const filters = ["organization_id = $1", "space_id = $2", "namespace = $3"];
    if (scope) {
      const project = { projectId: scope.projectId };
      params.push(
        serializedPostgresJsonbValue(project, { valueLabel: "Ontology version history project filter" }).json,
        serializedPostgresJsonbValue(
          { payload: project },
          { valueLabel: "Ontology version history payload project filter" }
        ).json,
        serializedPostgresJsonbValue(
          { payload: { projectBinding: project } },
          { valueLabel: "Ontology version history project binding filter" }
        ).json
      );
      const projectIndex = params.length - 2;
      const projectFilter = `(
        change_set @> $${projectIndex}::jsonb
        or (nullif(change_set ->> 'projectId', '') is null and (
          change_set @> $${projectIndex + 1}::jsonb
          or (nullif(change_set #>> '{payload,projectId}', '') is null and change_set @> $${projectIndex + 2}::jsonb)
        ))
      )`;
      filters.push(projectFilter);
      if (scope.versionId) {
        params.push(scope.versionId);
        filters.push(`version_id = $${params.length}`);
      }
      if (scope.resource) {
        const { kind, id } = scope.resource;
        params.push(
          serializedPostgresJsonbValue([{ kind, id }], { valueLabel: "Ontology version history resource filter" }).json,
          serializedPostgresJsonbValue({
            definitions: [{ definitionType: kind === "link_type" ? "link" : kind, definitionId: id }]
          }, { valueLabel: "Ontology version history definition filter" }).json
        );
        filters.push(`(affected_resources @> $${params.length - 1}::jsonb or change_set @> $${params.length}::jsonb)`);
      }
      if (scope.beforeVersionId) {
        params.push(scope.beforeVersionId);
        filters.push(`(published_at, version_id) < (
          select boundary.published_at, boundary.version_id
            from platform_ontology_versions boundary
           where boundary.organization_id = $1 and boundary.space_id = $2 and boundary.namespace = $3
             and boundary.version_id = $${params.length}
             and ${projectFilter}
        )`);
      }
    }
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select version_id, parent_version_id, registry_base_version, content_hash, working_state_id,
              working_state_revision, published_at, published_by, affected_resources, definition_count,
              source_mapping_ids, change_set, publish_receipt_id
         from platform_ontology_versions
        where ${filters.join(" and ")}
        order by published_at desc, version_id desc
        limit $4`,
      params
    );
    return result.rows.map((row) => ({
      versionId: String(row.version_id),
      ...(row.parent_version_id ? { parentVersionId: String(row.parent_version_id) } : {}),
      registryBaseVersion: String(row.registry_base_version),
      contentHash: String(row.content_hash),
      workingStateId: String(row.working_state_id),
      workingStateRevision: Number(row.working_state_revision),
      publishedAt: iso(row.published_at),
      publishedBy: String(row.published_by),
      affectedResources: Array.isArray(row.affected_resources) ? row.affected_resources : [],
      definitionCount: Number(row.definition_count),
      sourceMappingIds: Array.isArray(row.source_mapping_ids) ? row.source_mapping_ids.map(String) : [],
      changeSet: row.change_set && typeof row.change_set === "object" ? row.change_set as Record<string, unknown> : {},
      ...(row.publish_receipt_id ? { publishReceiptId: String(row.publish_receipt_id) } : {})
    }));
  }

  async listHealthObservations(namespace: string, limit = 1000, tenantScope: PlatformTenantScope = {}): Promise<OntologyHealthObservation[]> {
    await this.ready();
    const tenant = platformTenantScope(tenantScope);
    const bounded = boundedLimit(limit, 1000, 10000);
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select issue_id, code, detail, resource_id, resource_kind, resource_scope, severity, blocks_publication, evidence,
              status, first_observed_at, last_observed_at, occurrence_count, ontology_version_id, owner,
              remediation, resolved_at, resolved_by
         from platform_ontology_health_observations
        where organization_id = $1 and space_id = $2 and namespace = $3
        order by (status in ('open', 'acknowledged')) desc, blocks_publication desc, severity, last_observed_at desc, issue_id
        limit $4`,
      [tenant.organizationId, tenant.spaceId, namespace, bounded]
    );
    return result.rows.map(postgresOntologyHealthObservation);
  }

  async pageHealthObservations(
    namespace: string, options: OntologyHealthReadOptions, tenantScope: PlatformTenantScope = {}
  ): Promise<OntologyHealthReadPage> {
    await this.ready();
    return pagePostgresOntologyHealth(this.pool, platformTenantScope(tenantScope), namespace, options);
  }

  async getHealthObservation(namespace: string, issueId: string, tenantScope: PlatformTenantScope = {}): Promise<OntologyHealthObservation | null> {
    await this.ready();
    return getPostgresOntologyHealthObservation(this.pool, platformTenantScope(tenantScope), namespace, issueId);
  }

  async updateHealthObservation(
    namespace: string,
    issueId: string,
    update: {
      status: "open" | "acknowledged" | "waived";
      owner?: string;
      remediation?: string;
      updatedAt: string;
      updatedBy: string;
    },
    tenantScope: PlatformTenantScope = {}
  ): Promise<boolean> {
    await this.ready();
    const tenant = platformTenantScope(tenantScope);
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `update platform_ontology_health_observations
          set status = $5,
              owner = coalesce($6, owner),
              remediation = coalesce($7, remediation),
              resolved_at = null,
              resolved_by = null,
              updated_at = $8::timestamptz
        where organization_id = $1 and space_id = $2 and namespace = $3 and issue_id = $4`,
      [
        tenant.organizationId,
        tenant.spaceId,
        namespace,
        issueId,
        update.status,
        update.owner ?? null,
        update.remediation ?? null,
        update.updatedAt
      ]
    );
    return (result.rowCount ?? 0) > 0;
  }
}
