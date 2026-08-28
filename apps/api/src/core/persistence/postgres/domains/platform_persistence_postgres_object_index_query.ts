import pg from "pg";
import type { PlatformObjectIndexObjectListOptions } from "../../../../platform/objects/platform_object_index_persistence.js";
import {
  encodePlatformObjectIndexCursor,
  encodePlatformObjectSetMemberCursor
} from "../../../../platform/objects/platform_object_index_persistence.js";
import { postgresObjectFilterExpressionPredicate } from "../platform_object_filter_expression_sql.js";
import { postgresObjectPropertyFilterPredicates } from "../platform_object_property_filter_sql.js";
import { postgresObjectSearchCandidateSet } from "../platform_object_search_sql.js";
import { postgresObjectSecurityPredicate } from "../platform_object_security_sql.js";
import { queryPostgresTenant } from "../platform_persistence_postgres_tenant.js";

export function indexedObjectWhere(
  namespace: string,
  tenant: { organizationId: string; spaceId: string },
  options: PlatformObjectIndexObjectListOptions,
  snapshotId?: string | null
): {
  candidateSetSql?: string;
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
  if (options.objectTypeId) {
    params.push(options.objectTypeId);
    where.push(`object_type_id = $${params.length}`);
  }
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
    "objects.property_text",
    "objects.payload -> 'properties'"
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
    params,
    usesSearch: Boolean(candidateSetSql),
    where
  };
}

export function hasIndexedObjectSearch(options: PlatformObjectIndexObjectListOptions): boolean {
  return Boolean(options.query?.trim());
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
    && options.security.kind === "object_security_disabled";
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

export function nextObjectIdCursor(rows: pg.QueryResultRow[], limit: number): { nextCursor?: string } {
  if (rows.length <= limit) return {};
  const last = rows[limit - 1];
  if (!last) return {};
  return {
    nextCursor: encodePlatformObjectIndexCursor({
      updatedAt: isoDateText(last.updated_at),
      objectId: String(last.object_id)
    })
  };
}

export function nextObjectSetMemberCursor(rows: pg.QueryResultRow[], limit: number): { nextCursor?: string } {
  if (rows.length <= limit) return {};
  const last = rows[limit - 1];
  if (!last) return {};
  return {
    nextCursor: encodePlatformObjectSetMemberCursor({
      ordinal: Number(last.ordinal)
    })
  };
}

function isoDateText(value: unknown): string {
  return value instanceof Date ? value.toISOString() : String(value);
}
