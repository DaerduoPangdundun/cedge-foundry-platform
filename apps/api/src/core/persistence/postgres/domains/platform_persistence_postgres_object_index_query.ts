import pg from "pg";
import type { PlatformObjectIndexCursor, PlatformObjectIndexObjectListOptions, PlatformObjectSetMemberCursor } from "../../../../platform/objects/index/platform_object_index_persistence.js";
import {
  encodePlatformObjectIndexCursor,
  encodePlatformObjectSetMemberCursor
} from "../../../../platform/objects/index/platform_object_index_persistence.js";
import { postgresObjectFilterExpressionPredicate } from "../platform_object_filter_expression_sql.js";
import { postgresObjectPropertyFilterPredicates } from "../platform_object_property_filter_sql.js";
import { postgresObjectSearchCandidateSet } from "../platform_object_search_sql.js";
import { postgresObjectSecurityPredicate } from "../platform_object_security_sql.js";
import { queryPostgresTenant } from "../platform_persistence_postgres_tenant.js";
import {
  postgresObjectSearchCandidateCte,
  postgresObjectSearchCandidateJoin,
  postgresSavedSetMembershipForQuery
} from "./platform_persistence_postgres_object_aggregation.js";

export function indexedObjectWhere(
  namespace: string,
  tenant: { organizationId: string; spaceId: string },
  options: PlatformObjectIndexObjectListOptions,
  snapshotId?: string | null
): {
  candidateSetSql?: string;
  objectTypeParam: number | undefined;
  params: unknown[];
  usesSearch: boolean;
  where: string[];
} {
  const params: unknown[] = [tenant.organizationId, tenant.spaceId, namespace];
  const where: string[] = [
    "organization_id = $1",
    "space_id = $2",
    "namespace = $3"
  ];
  let snapshotParam: number | undefined;
  if (snapshotId !== undefined) {
    params.push(snapshotId);
    snapshotParam = params.length;
  }
  const objectTypeParam = options.objectTypeId ? pushParam(params, options.objectTypeId) : undefined;
  if (objectTypeParam !== undefined) where.push(`object_type_id = $${objectTypeParam}`);
  if (options.providerId) {
    params.push(options.providerId);
    where.push(`provider_id = $${params.length}`);
  }
  const query = options.query?.trim();
  const candidateSetSql = query && snapshotParam !== undefined
    ? postgresObjectSearchCandidateSet(query, params, {
        namespaceParam: 3,
        snapshotParam
      })
    : undefined;
  for (const predicate of postgresObjectPropertyFilterPredicates(
    options.filters,
    params,
    "(objects.record_data -> 'properties')"
  )) {
    where.push(predicate);
  }
  const filterExpression = postgresObjectFilterExpressionPredicate(options.filterExpression, params);
  if (filterExpression) where.push(filterExpression);
  const securityPredicate = postgresObjectSecurityPredicate(options.security, params);
  where.push(securityPredicate);
  addProjectScopeFilter([where], params, options);
  return {
    ...(candidateSetSql ? { candidateSetSql } : {}),
    objectTypeParam,
    params,
    usesSearch: Boolean(candidateSetSql),
    where
  };
}

export function hasIndexedObjectSearch(options: PlatformObjectIndexObjectListOptions): boolean {
  return Boolean(options.query?.trim());
}

export function indexedObjectsFromActiveLocators(locatorPredicate: string): string {
  // Keep the physical row lookup bounded by its primary key. Both tables enforce their own RLS policies.
  return `(select physical_row.*, active.replacement_scope
    from platform_active_indexed_objects active
    cross join lateral (
      select physical.* from platform_indexed_objects physical
      where physical.organization_id = $1 and physical.space_id = $2 and physical.namespace = $3
        and physical.snapshot_id = active.snapshot_id and physical.object_key = active.object_key
      limit 1
    ) physical_row
    where active.organization_id = $1 and active.space_id = $2 and active.namespace = $3
      and ${locatorPredicate})`;
}

export function canUseProjectObjectTypeCountFunction(
  options: PlatformObjectIndexObjectListOptions
): options is PlatformObjectIndexObjectListOptions & { projectId: string } {
  return Boolean(options.projectId)
    && !options.resourceId
    && !options.objectTypeId
    && !options.providerId
    && !options.query?.trim()
    && !options.filters
    && !options.filterExpression
    && !options.savedSetMembership
    && !options.savedSetMembershipExpression
    && options.security.kind === "object_security_disabled"
    && options.security.reason === "trusted_maintenance";
}

export function indexedObjectTypeCountQuery(
  namespace: string,
  tenant: { organizationId: string; spaceId: string },
  options: PlatformObjectIndexObjectListOptions,
  searchSnapshotId?: string,
): { sql: string; params: unknown[] } {
  if (canUseProjectObjectTypeCountFunction(options)) {
    return {
      sql: `select object_type_id, object_count
            from public.platform_count_indexed_object_types_by_source_prefix($1, $2, $3, $4)`,
      params: [tenant.organizationId, tenant.spaceId, namespace, `dataset:${encodeURIComponent(options.projectId)}:`],
    };
  }
  const { candidateSetSql, params, where } = indexedObjectWhere(namespace, tenant, options, searchSnapshotId);
  const membership = postgresSavedSetMembershipForQuery(params, tenant, namespace, options);
  const sql = `with ${postgresObjectSearchCandidateCte(candidateSetSql)}${membership.cteSql}visible_objects as (
      select objects.object_type_id
      from platform_active_indexed_objects_view objects
      ${postgresObjectSearchCandidateJoin(candidateSetSql)}
      ${membership.joinSql}
      where ${where.join(" and ")}
    )
    select object_type_id, count(*)::integer as object_count
    from visible_objects
    group by object_type_id`;
  return { sql, params };
}

export async function latestIndexedObjectSnapshotId(
  pool: pg.Pool,
  namespace: string,
  tenant: { organizationId: string; spaceId: string }
): Promise<string | undefined> {
  const result = await queryPostgresTenant(
    pool,
    tenant,
    `select snapshot_id
     from platform_object_index_snapshots
     where organization_id = $1 and space_id = $2 and namespace = $3 and is_latest = true
     order by indexed_at desc
     limit 1`,
    [tenant.organizationId, tenant.spaceId, namespace]
  );
  return result.rows[0]?.snapshot_id ? String(result.rows[0].snapshot_id) : undefined;
}

function addProjectScopeFilter(
  whereGroups: string[][],
  params: unknown[],
  options: PlatformObjectIndexObjectListOptions
): void {
  if (options.projectId) {
    params.push(`dataset:${encodeURIComponent(options.projectId)}:`);
    const projectScopePredicate = `replacement_scope = $${params.length}::text`;
    for (const where of whereGroups) where.push(projectScopePredicate);
    if (options.resourceId) {
      params.push(projectDatasetDataSourceId(options.projectId, options.resourceId));
      const predicate = `data_source_id = $${params.length}::text`;
      for (const where of whereGroups) where.push(predicate);
    }
    return;
  }
  if (options.scope !== "all") {
    for (const where of whereGroups) where.push("replacement_scope is null");
  }
}

function projectDatasetDataSourceId(projectId: string, resourceId: string): string {
  return `dataset:${encodeURIComponent(projectId)}:${encodeURIComponent(resourceId)}`;
}

export function unique(values: string[]): string[] {
  return Array.from(new Set(values));
}

export function pushParam(params: unknown[], value: unknown): number {
  params.push(value);
  return params.length;
}

export function indexedObjectPageTotal(visibleRows: number, hasMore: boolean): number {
  return hasMore ? visibleRows + 1 : visibleRows;
}

export function nextObjectIdCursor(rows: pg.QueryResultRow[], limit: number, snapshotId: string | undefined): { nextCursor?: string } {
  if (!snapshotId || rows.length <= limit) return {};
  const last = rows[limit - 1];
  if (!last) return {};
  return {
    nextCursor: encodePlatformObjectIndexCursor({
      updatedAt: typeof last.cursor_updated_at === "string" ? last.cursor_updated_at : isoDateText(last.updated_at),
      objectId: String(last.object_id),
      snapshotId,
      ...(typeof last.object_type_id === "string" ? { objectTypeId: last.object_type_id } : {})
    })
  };
}

export function indexedObjectCursorPredicate(cursor: PlatformObjectIndexCursor | null, params: unknown[]): string | undefined {
  if (!cursor) return undefined;
  const updatedAt = pushParam(params, cursor.updatedAt);
  const objectId = pushParam(params, cursor.objectId);
  if (!cursor.objectTypeId) return `(updated_at < $${updatedAt}::timestamptz or (updated_at = $${updatedAt}::timestamptz and object_id < $${objectId}))`;
  const objectTypeId = pushParam(params, cursor.objectTypeId);
  return `(updated_at, object_id, object_type_id) < ($${updatedAt}::timestamptz, $${objectId}, $${objectTypeId})`;
}

export function nextObjectSetMemberCursor(
  rows: pg.QueryResultRow[],
  limit: number,
  binding: Omit<PlatformObjectSetMemberCursor, "ordinal">
): { nextCursor?: string } {
  if (rows.length <= limit) return {};
  const last = rows[limit - 1];
  if (!last) return {};
  return {
    nextCursor: encodePlatformObjectSetMemberCursor({
      ...binding,
      ordinal: Number(last.ordinal)
    })
  };
}

export function postgresSavedObjectSetMembershipVersionSql(objectSetIdParam: 4 | 5): string {
  return `select membership_version from platform_saved_object_sets
          where organization_id = $1 and space_id = $2 and namespace = $3 and object_set_id = $${objectSetIdParam}`;
}

function isoDateText(value: unknown): string {
  return value instanceof Date ? value.toISOString() : String(value);
}
