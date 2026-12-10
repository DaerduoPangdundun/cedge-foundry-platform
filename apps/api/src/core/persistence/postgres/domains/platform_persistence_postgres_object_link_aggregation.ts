import pg from "pg";
import { PLATFORM_OBJECT_LINK_AGGREGATION_MAX_OBJECT_IDS } from "#shared/objects";
import type {
  PlatformObjectIndexLinkAggregationOptions,
  PlatformObjectIndexLinkAggregationResult
} from "../../../../platform/objects/index/platform_object_index_persistence.js";
import type { PlatformTenantScope } from "../../../../platform/tenancy/platform_tenant_scope.js";
import { postgresObjectFilterExpressionPredicate } from "../platform_object_filter_expression_sql.js";
import { postgresObjectSecurityPredicate } from "../platform_object_security_sql.js";
import { queryPostgresTenant } from "../platform_persistence_postgres_tenant.js";

export async function aggregatePostgresObjectLinks(options: {
  pool: pg.Pool;
  namespace: string;
  tenant: PlatformTenantScope;
  request: PlatformObjectIndexLinkAggregationOptions;
}): Promise<PlatformObjectIndexLinkAggregationResult> {
  const objectIds = unique(options.request.objectIds);
  if (!objectIds.length) return { groups: [] };
  const params: unknown[] = [
    options.tenant.organizationId,
    options.tenant.spaceId,
    options.namespace,
    objectIds,
    options.request.objectTypeId,
    options.request.linkTypeId,
    options.request.linkedObjectTypeId
  ];
  const direction = options.request.direction;
  const sourceId = direction === "incoming"
    ? "links.target_object_id"
    : "links.source_object_id";
  const sourceType = direction === "incoming"
    ? "links.target_object_type_id"
    : "links.source_object_type_id";
  const linkedId = direction === "incoming"
    ? "links.source_object_id"
    : "links.target_object_id";
  const linkedType = direction === "incoming"
    ? "links.source_object_type_id"
    : "links.target_object_type_id";
  const endpointFilters = direction === "incoming" ? "$7, null, $5, $4" : "$5, $4, $7, null";
  const sourcePredicates = [
    ...projectScopePredicates("source_objects", params, options.request)
  ];
  const sourceSecurity = postgresObjectSecurityPredicate(
    options.request.sourceSecurity,
    params,
    "source_objects"
  );
  sourcePredicates.push(sourceSecurity);
  const predicates = [
    "links.organization_id = $1",
    "links.space_id = $2",
    "links.namespace = $3",
    `${sourceType} = $5`,
    "links.link_type_id = $6",
    `${linkedType} = $7`,
    ...projectScopePredicates("linked_objects", params, options.request)
  ];
  const linkedSecurity = postgresObjectSecurityPredicate(
    options.request.linkedSecurity,
    params,
    "linked_objects"
  );
  predicates.push(linkedSecurity);
  const filter = postgresObjectFilterExpressionPredicate(
    options.request.filterExpression,
    params,
    "linked_objects"
  );
  if (filter) predicates.push(filter);
  const result = await queryPostgresTenant(
    options.pool,
    {
      ...options.tenant,
      sourceSecurity: options.request.sourceSecurity,
      linkedSecurity: options.request.linkedSecurity
    },
    `with requested as (
       select source_object_id, ordinal
       from unnest($4::text[]) with ordinality requested(source_object_id, ordinal)
     ),
     authorized_requested as (
       select requested.source_object_id, requested.ordinal
       from requested
       cross join lateral (
         select current_source.* from platform_active_indexed_objects_view current_source
         where current_source.organization_id = $1 and current_source.space_id = $2 and current_source.namespace = $3
           and current_source.object_key = $5::text || ':' || requested.source_object_id
           and current_source.object_type_id = $5 and current_source.object_id = requested.source_object_id
         limit 1
       ) source_objects
       where ${sourcePredicates.length ? sourcePredicates.join(" and ") : "true"}
     ),
     counted as (
       select ${sourceId} as source_object_id,
              count(distinct linked_objects.object_key)::integer as object_count
       from public.platform_visible_active_object_links($1, $2, $3, null, ${endpointFilters}, array[$6]::text[], null) links
       join authorized_requested
         on authorized_requested.source_object_id = ${sourceId}
       cross join lateral (
         select current_linked.* from platform_active_indexed_objects_view current_linked
         where current_linked.organization_id = $1 and current_linked.space_id = $2 and current_linked.namespace = $3
           and current_linked.object_key = $7::text || ':' || ${linkedId}
           and current_linked.object_type_id = $7 and current_linked.object_id = ${linkedId}
         limit 1
       ) linked_objects
       where ${predicates.join(" and ")}
         and ${sourceId} = any($4::text[])
       group by ${sourceId}
     )
     select authorized_requested.source_object_id,
            coalesce(counted.object_count, 0)::integer as object_count
     from authorized_requested
     left join counted using (source_object_id)
     order by authorized_requested.ordinal`,
    params
  );
  return {
    groups: result.rows.map((row) => ({
      sourceObjectId: String(row.source_object_id),
      objectCount: Math.max(0, Number(row.object_count) || 0)
    }))
  };
}

function projectScopePredicates(
  alias: string,
  params: unknown[],
  request: Pick<
    PlatformObjectIndexLinkAggregationOptions,
    "projectId" | "resourceId" | "scope"
  >
): string[] {
  if (request.projectId) {
    if (request.resourceId) {
      params.push(
        `dataset:${encodeURIComponent(request.projectId)}:${encodeURIComponent(request.resourceId)}`
      );
      return [`${alias}.data_source_id = $${params.length}::text`];
    }
    params.push(
      `dataset:${escapeLike(encodeURIComponent(request.projectId))}:%`
    );
    return [`${alias}.data_source_id like $${params.length}::text escape '\\'`];
  }
  return request.scope === "all"
    ? []
    : [`(${alias}.data_source_id is null or ${alias}.data_source_id not like 'dataset:%:%')`];
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (character) => `\\${character}`);
}

function unique(values: readonly string[]): string[] {
  if (values.length > PLATFORM_OBJECT_LINK_AGGREGATION_MAX_OBJECT_IDS) {
    throw new Error(
      `object link aggregation exceeds the ${PLATFORM_OBJECT_LINK_AGGREGATION_MAX_OBJECT_IDS}-object query budget`
    );
  }
  const uniqueValues: string[] = [];
  const seen = new Set<string>();
  for (const value of values) {
    const normalized = value.trim();
    if (!normalized || normalized.length > 500) {
      throw new Error("object link aggregation contains an invalid object id");
    }
    if (seen.has(normalized)) continue;
    seen.add(normalized);
    uniqueValues.push(normalized);
  }
  return uniqueValues;
}
