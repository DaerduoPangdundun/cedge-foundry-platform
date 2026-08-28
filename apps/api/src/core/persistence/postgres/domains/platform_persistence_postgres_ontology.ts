import pg from "pg";
import type {
  PlatformOntologyDefinitionClearOperation,
  PlatformOntologyDefinitionPersistence,
  PlatformOntologyDefinitionProjection,
  PlatformOntologyDefinitionReplaceOperation,
  PlatformOntologyHealthObservationsReplaceOperation,
  PlatformOntologyVersionActivateOperation,
  PlatformOntologyVersionRecord
} from "../../../../ontology/storage/platform_ontology_definition_persistence.js";
import type { OntologyActiveVersion, OntologyHealthObservation } from "#shared/ontology";
import type {
  PlatformObjectSecurityReferenceUsageResponse,
  PlatformObjectSecurityReferenceValidationRequest
} from "#shared/identity";
import { platformTenantScope, type PlatformTenantScope } from "../../../../platform/tenancy/platform_tenant_scope.js";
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
  for (const batch of serializedPostgresJsonbBatches(operation.definitions, (definition) => ({
    definition_type: definition.definitionType,
    definition_id: definition.definitionId,
    project_id: definition.projectId ?? null,
    resource_id: definition.resourceId ?? null,
    resource_type: definition.resourceType ?? null,
    resource_name: definition.resourceName ?? null,
    payload: definition.payload
  }), { rowLabel: (row) => `${row.definition_type}:${row.definition_id}` })) {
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
       on conflict (organization_id, space_id, namespace, status, draft_id, published_version, definition_type, definition_id)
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

export async function activatePostgresOntologyVersion(
  client: pg.PoolClient,
  operation: PlatformOntologyVersionActivateOperation
): Promise<void> {
  const tenant = await setPostgresTenantContext(client, operation);
  const active = await client.query(
    `select version_id
       from platform_ontology_active_versions
      where organization_id = $1 and space_id = $2 and namespace = $3
      for update`,
    [tenant.organizationId, tenant.spaceId, operation.namespace]
  );
  const currentVersionId = active.rows[0]?.version_id ? String(active.rows[0].version_id) : undefined;
  if ((currentVersionId ?? undefined) !== (operation.version.parentVersionId ?? undefined)) {
    throw new Error(`ontology active version changed: expected ${operation.version.parentVersionId ?? "none"}, received ${currentVersionId ?? "none"}`);
  }
  const version = operation.version;
  const inserted = await client.query(
    `insert into platform_ontology_versions
       (organization_id, space_id, namespace, version_id, parent_version_id, registry_base_version, content_hash,
        working_state_id, working_state_revision, published_at, published_by, affected_resources, definition_count,
        source_mapping_ids, change_set, publish_receipt_id)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::timestamptz, $11, $12::jsonb, $13, $14::text[], $15::jsonb, $16)
     on conflict (organization_id, space_id, namespace, version_id) do nothing
     returning content_hash`,
    [
      tenant.organizationId,
      tenant.spaceId,
      operation.namespace,
      version.versionId,
      version.parentVersionId ?? null,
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
  if (!inserted.rowCount) {
    const existing = await client.query(
      `select content_hash, working_state_id, working_state_revision
         from platform_ontology_versions
        where organization_id = $1 and space_id = $2 and namespace = $3 and version_id = $4`,
      [tenant.organizationId, tenant.spaceId, operation.namespace, version.versionId]
    );
    const row = existing.rows[0];
    if (!row || String(row.content_hash) !== version.contentHash || String(row.working_state_id) !== version.workingStateId
      || Number(row.working_state_revision) !== version.workingStateRevision) {
      throw new Error(`immutable ontology version collision: ${version.versionId}`);
    }
  }
  await client.query(
    `insert into platform_ontology_active_versions
       (organization_id, space_id, namespace, version_id, previous_version_id, activated_at, activated_by, updated_at)
     values ($1, $2, $3, $4, $5, $6::timestamptz, $7, now())
     on conflict (organization_id, space_id, namespace)
     do update set version_id = excluded.version_id,
                   previous_version_id = excluded.previous_version_id,
                   activated_at = excluded.activated_at,
                   activated_by = excluded.activated_by,
                   updated_at = now()`,
    [
      tenant.organizationId,
      tenant.spaceId,
      operation.namespace,
      operation.activation.versionId,
      operation.activation.previousVersionId ?? null,
      operation.activation.activatedAt,
      operation.activation.activatedBy
    ]
  );
}

export async function replacePostgresOntologyHealthObservations(
  client: pg.PoolClient,
  operation: PlatformOntologyHealthObservationsReplaceOperation
): Promise<void> {
  const tenant = await setPostgresTenantContext(client, operation);
  await stagePostgresOntologyHealthActiveIssueIds(client, operation.observations);
  await client.query(
    `update platform_ontology_health_observations
        set status = 'resolved', resolved_at = $4::timestamptz, updated_at = now()
      where organization_id = $1 and space_id = $2 and namespace = $3
        and status in ('open', 'acknowledged')
        and not exists (
          select 1
          from pg_temp.platform_ontology_health_active_issue_ids active_issue
          where active_issue.issue_id = platform_ontology_health_observations.issue_id
        )`,
    [tenant.organizationId, tenant.spaceId, operation.namespace, operation.evaluatedAt]
  );
  for (const batch of serializedPostgresJsonbBatches(operation.observations, (observation) => ({
    issue_id: observation.issueId,
    code: observation.code,
    detail: observation.detail,
    resource_id: observation.resourceId,
    resource_kind: observation.resourceKind,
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
        (organization_id, space_id, namespace, issue_id, code, detail, resource_id, resource_kind, severity,
         blocks_publication, evidence, status, first_observed_at, last_observed_at, occurrence_count,
         ontology_version_id, owner, remediation, resolved_at, resolved_by, updated_at)
       select $1, $2, $3, rows.issue_id, rows.code, rows.detail, rows.resource_id, rows.resource_kind, rows.severity,
              rows.blocks_publication, rows.evidence, rows.status, rows.first_observed_at::timestamptz,
              rows.last_observed_at::timestamptz, rows.occurrence_count, rows.ontology_version_id, rows.owner,
              rows.remediation, rows.resolved_at::timestamptz, rows.resolved_by, now()
         from jsonb_to_recordset($4::jsonb) as rows(
           issue_id text, code text, detail text, resource_id text, resource_kind text, severity text,
           blocks_publication boolean, evidence jsonb, status text, first_observed_at text, last_observed_at text,
           occurrence_count integer, ontology_version_id text, owner text, remediation text, resolved_at text, resolved_by text
         )
       on conflict (organization_id, space_id, namespace, issue_id)
       do update set code = excluded.code,
                     detail = excluded.detail,
                     resource_id = excluded.resource_id,
                     resource_kind = excluded.resource_kind,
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
                     updated_at = now()`,
      [tenant.organizationId, tenant.spaceId, operation.namespace, batch.json]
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

  async listPublished(
    namespace: string,
    limit = 2000,
    tenantScope: PlatformTenantScope = {}
  ): Promise<PlatformOntologyDefinitionProjection[]> {
    await this.ready();
    const bounded = boundedLimit(limit, 2000, 10000);
    const tenant = platformTenantScope(tenantScope);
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
              payload
       from platform_ontology_definitions
       where organization_id = $1 and space_id = $2 and namespace = $3 and status = 'published'
       order by published_at, draft_id, published_version, definition_type, definition_id
       limit $4`,
      [tenant.organizationId, tenant.spaceId, namespace, bounded]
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
      publishedAt: iso(row.published_at),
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

  async listVersions(namespace: string, limit = 100, tenantScope: PlatformTenantScope = {}): Promise<PlatformOntologyVersionRecord[]> {
    await this.ready();
    const tenant = platformTenantScope(tenantScope);
    const bounded = boundedLimit(limit, 100, 1000);
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select version_id, parent_version_id, registry_base_version, content_hash, working_state_id,
              working_state_revision, published_at, published_by, affected_resources, definition_count,
              source_mapping_ids, change_set, publish_receipt_id
         from platform_ontology_versions
        where organization_id = $1 and space_id = $2 and namespace = $3
        order by published_at desc, version_id desc
        limit $4`,
      [tenant.organizationId, tenant.spaceId, namespace, bounded]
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
      `select issue_id, code, detail, resource_id, resource_kind, severity, blocks_publication, evidence,
              status, first_observed_at, last_observed_at, occurrence_count, ontology_version_id, owner,
              remediation, resolved_at, resolved_by
         from platform_ontology_health_observations
        where organization_id = $1 and space_id = $2 and namespace = $3
        order by (status in ('open', 'acknowledged')) desc, blocks_publication desc, severity, last_observed_at desc, issue_id
        limit $4`,
      [tenant.organizationId, tenant.spaceId, namespace, bounded]
    );
    return result.rows.map((row) => ({
      issueId: String(row.issue_id),
      code: String(row.code) as OntologyHealthObservation["code"],
      detail: String(row.detail),
      resourceId: String(row.resource_id),
      resourceKind: String(row.resource_kind) as OntologyHealthObservation["resourceKind"],
      severity: String(row.severity) as OntologyHealthObservation["severity"],
      blocksPublication: Boolean(row.blocks_publication),
      evidence: Array.isArray(row.evidence) ? row.evidence.map(String) : [],
      status: String(row.status) as OntologyHealthObservation["status"],
      firstObservedAt: iso(row.first_observed_at),
      lastObservedAt: iso(row.last_observed_at),
      occurrenceCount: Number(row.occurrence_count),
      ...(row.ontology_version_id ? { ontologyVersionId: String(row.ontology_version_id) } : {}),
      ...(row.owner ? { owner: String(row.owner) } : {}),
      ...(row.remediation ? { remediation: String(row.remediation) } : {}),
      ...(row.resolved_at ? { resolvedAt: iso(row.resolved_at) } : {}),
      ...(row.resolved_by ? { resolvedBy: String(row.resolved_by) } : {})
    }));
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
