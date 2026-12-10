import type pg from "pg";
import type { OntologyHealthObservation } from "#shared/ontology";
import type { OntologyHealthReadOptions, OntologyHealthReadPage } from "../../../../ontology/storage/platform_ontology_health_read.js";
import { ontologyHealthPageBoundary } from "../../../../ontology/storage/platform_ontology_health_read.js";
import type { ResolvedPlatformTenantScope } from "../../../../platform/tenancy/platform_tenant_scope.js";
import { serializedPostgresJsonbBatches } from "../platform_persistence_postgres_jsonb_batches.js";
import { boundedLimit, iso } from "../platform_persistence_postgres_model.js";
import { queryPostgresTenant } from "../platform_persistence_postgres_tenant.js";

const HEALTH_ORDER = `active desc, blocks_publication desc, severity, last_observed_at desc, issue_id collate "C"`;

const MATCH_HEALTH_TARGET = `(t.match_scope = 'any' or t.resource_scope is not distinct from o.resource_scope)
  and not (o.code = any(t.except_codes))`;
const GROUPED_HEALTH_FINDING = `(o.resource_kind = 'object_type' and o.code = 'duplicate_api_name')`;

// Evidence on an API-name collision names every participating definition. An
// ordinary resource ID match cannot authorize this grouped finding.
const GROUPED_HEALTH_VISIBLE = `o.resource_scope is not null and (
    select count(distinct member_id) > 1 and bool_and(exists (
      select 1 from targets t where t.resource_kind = 'object_type' and t.resource_id = member_id
        and t.match_scope = 'exact' and t.resource_scope = o.resource_scope
    )) from jsonb_array_elements_text(case when jsonb_typeof(o.evidence) = 'array' then o.evidence else '[]'::jsonb end) as evidence(member_id)
  )`;

export async function pagePostgresOntologyHealth(
  pool: pg.Pool,
  tenant: ResolvedPlatformTenantScope,
  namespace: string,
  options: OntologyHealthReadOptions
): Promise<OntologyHealthReadPage> {
  const limit = boundedLimit(options.limit, 1000, 10000);
  const targets = options.targets && Array.from(serializedPostgresJsonbBatches(options.targets, target => ({
    resource_kind: target.resourceKind,
    resource_id: target.resourceId ?? null,
    match_scope: target.scope,
    resource_scope: target.resourceScope ?? null,
    except_codes: target.exceptCodes ?? []
  })), batch => batch.json);
  const { after } = options;
  const result = await queryPostgresTenant(pool, tenant,
    `with targets as materialized (
      select target.* from unnest($5::text[]) as batch(encoded)
      cross join lateral jsonb_to_recordset(batch.encoded::jsonb) as target(
        resource_kind text, resource_id text, match_scope text, resource_scope jsonb, except_codes text[]
      )
    ), candidates as materialized (
      select o.*, (o.status in ('open', 'acknowledged')) as active
      from platform_ontology_health_observations o
      where o.organization_id = $1 and o.space_id = $2 and o.namespace = $3
        and ($6::text[] is null or o.code = any($6))
        and (not $7::boolean or o.status in ('open', 'acknowledged'))
        and ($8::text = '' or strpos(lower(concat_ws(' ', o.issue_id, o.code, o.detail, o.resource_id,
          o.resource_kind, coalesce(o.resource_scope::text, ''), o.severity, o.status, o.evidence::text,
          coalesce(o.owner, ''), coalesce(o.remediation, ''))), lower($8)) > 0)
    ), authorized as materialized (
      select * from candidates
      where $5::text[] is null or issue_id in (
        select o.issue_id from candidates o where not ${GROUPED_HEALTH_FINDING} and exists (
          select 1 from targets t where t.resource_kind = o.resource_kind and t.resource_id = o.resource_id and ${MATCH_HEALTH_TARGET}
        )
        union all
        select o.issue_id from candidates o where not ${GROUPED_HEALTH_FINDING} and exists (
          select 1 from targets t where t.resource_kind = o.resource_kind and t.resource_id is null and ${MATCH_HEALTH_TARGET}
        )
        union all
        select o.issue_id from candidates o where ${GROUPED_HEALTH_FINDING} and ${GROUPED_HEALTH_VISIBLE}
      )
    ), page as (
      select authorized.*, to_char(last_observed_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as cursor_time
      from authorized
      where $12::timestamptz is null or
        (not active, not blocks_publication, severity, -extract(epoch from last_observed_at), issue_id collate "C") >
        (not $9::boolean, not $10::boolean, $11::text, -extract(epoch from $12::timestamptz), $13::text collate "C")
      order by ${HEALTH_ORDER}
      limit $4
    )
    select jsonb_build_object(
      'total', count(*),
      'open', count(*) filter (where status = 'open'),
      'acknowledged', count(*) filter (where status = 'acknowledged'),
      'resolved', count(*) filter (where status = 'resolved'),
      'waived', count(*) filter (where status = 'waived'),
      'blocking', count(*) filter (where active and blocks_publication),
      'errors', count(*) filter (where severity = 'error' and status <> 'resolved'),
      'warnings', count(*) filter (where severity = 'warning' and status <> 'resolved')
    ) as summary,
    (select coalesce(jsonb_agg(to_jsonb(page) order by ${HEALTH_ORDER}), '[]'::jsonb) from page) as observations
    from authorized`,
    [tenant.organizationId, tenant.spaceId, namespace, limit + 1, targets ?? null,
      options.codes ?? null, options.activeOnly ?? false, options.query ?? "", after?.active ?? null, after?.blocking ?? null,
      after?.severity ?? null, after?.lastObservedAt ?? null, after?.issueId ?? null]
  );
  const { summary, observations: rows } = result.rows[0] as { summary: OntologyHealthReadPage["summary"]; observations: pg.QueryResultRow[] };
  const observations = rows.slice(0, limit).map(postgresOntologyHealthObservation);
  const last = observations.at(-1);
  return {
    observations,
    summary,
    next: last && rows.length > limit ? ontologyHealthPageBoundary(last, String(rows[limit - 1].cursor_time)) : null
  };
}

export async function getPostgresOntologyHealthObservation(
  pool: pg.Pool, tenant: ResolvedPlatformTenantScope, namespace: string, issueId: string
): Promise<OntologyHealthObservation | null> {
  const result = await queryPostgresTenant(pool, tenant,
    `select * from platform_ontology_health_observations
      where organization_id = $1 and space_id = $2 and namespace = $3 and issue_id = $4`,
    [tenant.organizationId, tenant.spaceId, namespace, issueId]);
  const row = result.rows[0];
  return row ? postgresOntologyHealthObservation(row) : null;
}

export function postgresOntologyHealthObservation(row: pg.QueryResultRow): OntologyHealthObservation {
  return {
    issueId: String(row.issue_id),
    code: String(row.code) as OntologyHealthObservation["code"],
    detail: String(row.detail),
    resourceId: String(row.resource_id),
    resourceKind: String(row.resource_kind) as OntologyHealthObservation["resourceKind"],
    ...(row.resource_scope ? { resourceScope: row.resource_scope as OntologyHealthObservation["resourceScope"] } : {}),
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
  };
}
