import pg from "pg";
import type { PlatformObjectProviderRegistryResponse } from "#shared/objects";
import type {
  PlatformObjectIndexPersistence,
  PlatformObjectIndexFrame,
  PlatformObjectIndexHistoryPage,
  PlatformObjectIndexHistoryOptions,
  PlatformObjectIndexLinkListOptions,
  PlatformObjectIndexLinkTraversalReader,
  PlatformObjectIndexAggregationOptions,
  PlatformObjectIndexAggregationResult,
  PlatformObjectIndexObjectIdQueryResult,
  PlatformObjectIndexObjectListOptions,
  PlatformObjectIndexRecordLookupOptions,
  PlatformObjectIndexSqlQueryOptions,
  PlatformObjectIndexObjectRef,
  PlatformObjectIndexObjectQueryResult,
  PlatformObjectIndexSecurityPlan,
  PlatformObjectIndexObjectTypeCounts,
  PlatformObjectIndexSnapshot,
  PlatformObjectIndexSnapshotCompactionResult,
  PlatformObjectLinkRecord,
  PlatformObjectSetPolicyPage,
  PlatformObjectSetPolicyPageOptions,
  PlatformObjectSetMemberCollectionKind,
  PlatformObjectSetMemberListOptions,
  PlatformObjectSetMemberQueryResult,
  PlatformObjectSetHistoryWindowOptions,
  PlatformObjectSetHistoryWindowResult,
  PlatformObjectSetMemberRecord,
  PlatformObjectSetIndexRecord,
  PlatformSavedObjectSetPage,
  PlatformSavedObjectSetPageOptions
} from "../../../../platform/objects/index/platform_object_index_persistence.js";
import {
  decodePlatformObjectIndexHistoryCursor,
  encodePlatformObjectIndexHistoryCursor
} from "../../../../platform/objects/index/platform_object_index_persistence.js";
import type { PlatformObjectRecord } from "../../../runtime/platform_runtime_services.js";
import type {
  PlatformObjectSetPolicyDescriptor,
  PlatformSavedObjectSetRecord
} from "../../../runtime/platform_runtime_services.js";
import type { PlatformTenantScope } from "../../../../platform/tenancy/platform_tenant_scope.js";
import { platformTenantScope } from "../../../../platform/tenancy/platform_tenant_scope.js";
import { objectIndexPageRequest } from "../../../../platform/objects/index/platform_object_index_pagination.js";
import {
  assertSavedObjectSetMembershipVersion,
  objectSetMemberPageRequest
} from "../../../../platform/objects/index/platform_object_set_member_pagination.js";
import { boundedLimit, iso, preciseCursorTimestampSql } from "../platform_persistence_postgres_model.js";
import { queryPostgresTenant } from "../platform_persistence_postgres_tenant.js";
import { postgresObjectSecurityPredicate } from "../platform_object_security_sql.js";
import {
  aggregatePostgresObjects,
  postgresSavedSetMembershipForQuery
} from "./platform_persistence_postgres_object_aggregation.js";
import { aggregatePostgresObjectLinks } from "./platform_persistence_postgres_object_link_aggregation.js";
import { queryPostgresObjectSql } from "./platform_persistence_postgres_object_sql.js";
import {
  createPostgresObjectIndexLinkReader,
  withPostgresObjectLinkReadSnapshot
} from "./platform_persistence_postgres_object_link_traversal.js";
import { getPostgresObjectSetTileCoverage } from "./platform_persistence_postgres_object_tiles.js";
import { compactPostgresObjectIndexSnapshots } from "./platform_persistence_postgres_object_index_compaction.js";
import { readPostgresActiveOntologyCounts } from "./platform_persistence_postgres_object_index_ontology_frame.js";
import { queryPostgresObjectIndexPage } from "./platform_persistence_postgres_object_index_page.js";
import { readPostgresSavedObjectSetSourceChain } from "./platform_persistence_postgres_saved_object_set_graph.js";
import {
  queryPostgresObjectSetHistoryWindow,
  readPostgresObjectIndexFrame
} from "./platform_persistence_postgres_object_index_history.js";
import {
  hasIndexedObjectSearch,
  indexedObjectCursorPredicate,
  indexedObjectPageTotal,
  indexedObjectTypeCountQuery,
  indexedObjectWhere,
  indexedObjectsFromActiveLocators,
  latestIndexedObjectSnapshotId,
  nextObjectIdCursor,
  nextObjectSetMemberCursor,
  postgresSavedObjectSetMembershipVersionSql,
  pushParam
} from "./platform_persistence_postgres_object_index_query.js";

export class PostgresPlatformObjectIndexPersistence implements PlatformObjectIndexPersistence {
  readonly supportsObjectSecurityPushdown = true as const;
  constructor(
    private readonly pool: pg.Pool,
    private readonly ready: () => Promise<void>
  ) {}
  private readonly linkReader = createPostgresObjectIndexLinkReader((scope, sql, params) =>
    queryPostgresTenant(this.pool, scope, sql, params)
  );

  async readActiveOntologyCounts(...args: Parameters<PlatformObjectIndexPersistence["readActiveOntologyCounts"]>) {
    await this.ready();
    return readPostgresActiveOntologyCounts(this.pool, ...args);
  }

  async withLinkTraversalSnapshot<T>(
    tenant: PlatformTenantScope,
    read: (reader: PlatformObjectIndexLinkTraversalReader) => Promise<T>
  ): Promise<T> {
    await this.ready();
    return withPostgresObjectLinkReadSnapshot(this.pool, tenant, read);
  }

  getObjectSetTileCoverage: NonNullable<PlatformObjectIndexPersistence["getObjectSetTileCoverage"]> = async (...args) => { await this.ready(); return getPostgresObjectSetTileCoverage(this.pool, ...args); };
  aggregateLinks: NonNullable<PlatformObjectIndexPersistence["aggregateLinks"]> = async (namespace, options) => {
    await this.ready();
    const tenant = platformTenantScope(options);
    return aggregatePostgresObjectLinks({
      pool: this.pool,
      namespace,
      tenant,
      request: options
    });
  };

  async getObject(
    namespace: string,
    objectTypeId: string,
    objectId: string,
    options: PlatformTenantScope & { security: PlatformObjectIndexObjectListOptions["security"] }
  ): Promise<PlatformObjectRecord | null> {
    await this.ready();
    return this.linkReader.getObject(namespace, objectTypeId, objectId, options);
  }

  async listObjects(
    namespace: string,
    options: PlatformObjectIndexObjectListOptions
  ): Promise<PlatformObjectRecord[]> {
    return (await this.queryObjects(namespace, options)).records;
  }

  async queryObjectSql(namespace: string, options: PlatformObjectIndexSqlQueryOptions) {
    await this.ready();
    return queryPostgresObjectSql(this.pool, namespace, options);
  }

  async queryObjects(
    namespace: string,
    options: PlatformObjectIndexObjectListOptions
  ): Promise<PlatformObjectIndexObjectQueryResult> {
    await this.ready();
    const tenant = platformTenantScope(options);
    const { cursor, expectedSnapshotId } = objectIndexPageRequest(options);
    const searchSnapshotId = hasIndexedObjectSearch(options)
      ? expectedSnapshotId ?? await latestIndexedObjectSnapshotId(this.pool, namespace, tenant)
      : undefined;
    if (hasIndexedObjectSearch(options) && !searchSnapshotId) {
      return {
        total: 0,
        totalMode: "lower_bound",
        hasMore: false,
        records: []
      };
    }
    const { candidateSetSql, params, usesSearch, where } = indexedObjectWhere(namespace, tenant, options, searchSnapshotId);
    const limit = boundedLimit(options.limit ?? 1000, 1000, 5000);
    const membership = postgresSavedSetMembershipForQuery(params, tenant, namespace, options);
    const hasMembership = Boolean(options.savedSetMembership || options.savedSetMembershipExpression);
    const unpagedWhere = [...where];
    const pagePredicate = indexedObjectCursorPredicate(cursor, params);
    if (pagePredicate) where.push(pagePredicate);
    params.push(limit + 1);
    const sql = hasMembership
      ? `with ${usesSearch ? `matched_object_keys as materialized (
           ${candidateSetSql}
         ),
         ` : ""}${membership.cteSql}filtered_members as materialized (
           select objects.payload, objects.object_id, objects.updated_at, objects.object_type_id
           from platform_active_indexed_objects_view objects
           ${usesSearch ? `join matched_object_keys search_candidates
             on search_candidates.object_key = objects.object_key` : ""}
           ${membership.joinSql}
           where ${unpagedWhere.join(" and ")}
         ),
         total_count as (
           select count(*)::integer as total
           from filtered_members
         ),
         page as (
           select payload, object_id, updated_at, object_type_id
           from filtered_members
           ${pagePredicate ? `where ${pagePredicate}` : ""}
           order by updated_at desc, object_id desc, object_type_id desc
           limit $${params.length}
         )
         select page.payload, page.object_id, page.updated_at, page.object_type_id, page.updated_at::text as cursor_updated_at, total_count.total
         from total_count
         left join page on true
         order by page.updated_at desc nulls last, page.object_id desc nulls last, page.object_type_id desc nulls last`
      : usesSearch
      ? `with matched_object_keys as materialized (
           ${candidateSetSql}
         )
         select payload, object_id, updated_at, object_type_id, updated_at::text as cursor_updated_at
         from platform_active_indexed_objects_view objects
         where ${where.join(" and ")}
           and exists (
             select 1 from matched_object_keys search_candidates
             where search_candidates.object_key = objects.object_key
           )
         order by updated_at desc, object_id desc, object_type_id desc
         limit $${params.length}`
      : `select payload, object_id, updated_at, object_type_id, updated_at::text as cursor_updated_at
         from platform_active_indexed_objects_view objects
         where ${where.join(" and ")}
         order by updated_at desc, object_id desc, object_type_id desc
         limit $${params.length}`;
    const result = await queryPostgresObjectIndexPage(
      (pageSql, values) => queryPostgresTenant(this.pool, { ...tenant, security: options.security }, pageSql, values),
      sql,
      params,
      expectedSnapshotId ?? searchSnapshotId,
    );
    const resultRows = result.rows.filter((row) => row.payload !== null && row.payload !== undefined);
    const rows = resultRows.slice(0, limit);
    const hasMore = resultRows.length > limit;
    return {
      ...(result.snapshotId ? { snapshotId: result.snapshotId } : {}),
      total: hasMembership
        ? Number(result.rows[0]?.total ?? 0)
        : indexedObjectPageTotal(rows.length, hasMore),
      totalMode: hasMembership ? "exact" : "lower_bound",
      hasMore,
      ...nextObjectIdCursor(resultRows, limit, result.snapshotId),
      records: rows.map((row) => row.payload as PlatformObjectRecord)
    };
  }

  async countObjectsByType(
    namespace: string,
    options: PlatformObjectIndexObjectListOptions
  ): Promise<PlatformObjectIndexObjectTypeCounts> {
    await this.ready();
    const tenant = platformTenantScope(options);
    const { expectedSnapshotId } = objectIndexPageRequest(options);
    const searchSnapshotId = hasIndexedObjectSearch(options)
      ? expectedSnapshotId ?? await latestIndexedObjectSnapshotId(this.pool, namespace, tenant)
      : undefined;
    if (hasIndexedObjectSearch(options) && !searchSnapshotId) {
      return { total: 0, objectTypes: {} };
    }
    const { sql, params } = indexedObjectTypeCountQuery(namespace, tenant, options, searchSnapshotId);
    const result = await queryPostgresObjectIndexPage(
      (frameSql, values) => queryPostgresTenant(this.pool, { ...tenant, security: options.security }, frameSql, values),
      sql,
      params,
      expectedSnapshotId ?? searchSnapshotId,
      "types",
    );
    const objectTypes = Object.fromEntries(
      result.rows.filter((row) => row.object_type_id != null).map((row) => [String(row.object_type_id), Number(row.object_count)])
    );
    return {
      total: Object.values(objectTypes).reduce((sum, count) => sum + count, 0),
      objectTypes
    };
  }

  async aggregateObjects(
    namespace: string,
    options: PlatformObjectIndexAggregationOptions
  ): Promise<PlatformObjectIndexAggregationResult> {
    await this.ready();
    const tenant = platformTenantScope(options);
    const searchSnapshotId = hasIndexedObjectSearch(options)
      ? await latestIndexedObjectSnapshotId(this.pool, namespace, tenant)
      : undefined;
    const { candidateSetSql, params, where } = indexedObjectWhere(
      namespace,
      tenant,
      options,
      hasIndexedObjectSearch(options) ? searchSnapshotId ?? null : undefined
    );
    return aggregatePostgresObjects({
      pool: this.pool,
      tenant: { ...tenant, security: options.security },
      namespace,
      query: options,
      params,
      where,
      ...(candidateSetSql ? { candidateSetSql } : {})
    });
  }

  async queryObjectIds(
    namespace: string,
    options: PlatformObjectIndexObjectListOptions
  ): Promise<PlatformObjectIndexObjectIdQueryResult> {
    await this.ready();
    const tenant = platformTenantScope(options);
    const { cursor, expectedSnapshotId } = objectIndexPageRequest(options);
    const searchSnapshotId = hasIndexedObjectSearch(options)
      ? expectedSnapshotId ?? await latestIndexedObjectSnapshotId(this.pool, namespace, tenant)
      : undefined;
    if (hasIndexedObjectSearch(options) && !searchSnapshotId) {
      return {
        total: 0,
        totalMode: "lower_bound",
        hasMore: false,
        objectIds: []
      };
    }
    const { candidateSetSql, objectTypeParam, params, usesSearch, where } = indexedObjectWhere(namespace, tenant, options, searchSnapshotId);
    const limit = boundedLimit(options.limit ?? 1000, 1000, 10000);
    const pagePredicate = indexedObjectCursorPredicate(cursor, params);
    if (pagePredicate) where.push(pagePredicate);
    const limitParam = pushParam(params, limit + 1);
    const objectsSource = expectedSnapshotId !== undefined && objectTypeParam !== undefined
      ? indexedObjectsFromActiveLocators(`active.object_type_id = $${objectTypeParam}`)
      : "platform_active_indexed_objects_view";
    const sql = usesSearch
      ? `with matched_object_keys as materialized (
           ${candidateSetSql}
         )
         select object_id, updated_at, object_type_id, updated_at::text as cursor_updated_at
         from platform_active_indexed_objects_view objects
         where ${where.join(" and ")}
           and exists (
             select 1 from matched_object_keys search_candidates
             where search_candidates.object_key = objects.object_key
           )
         order by updated_at desc, object_id desc, object_type_id desc
         limit $${limitParam}`
      : `select object_id, updated_at, object_type_id, updated_at::text as cursor_updated_at
         from ${objectsSource} objects
         where ${where.join(" and ")}
         order by updated_at desc, object_id desc, object_type_id desc
         limit $${limitParam}`;
    const result = await queryPostgresObjectIndexPage(
      (pageSql, values) => queryPostgresTenant(this.pool, { ...tenant, security: options.security }, pageSql, values),
      sql,
      params,
      expectedSnapshotId ?? searchSnapshotId,
    );
    const resultRows = result.rows.filter((row) => row.object_id !== null && row.object_id !== undefined);
    const rows = resultRows.slice(0, limit);
    const hasMore = resultRows.length > limit;
    return {
      ...(result.snapshotId ? { snapshotId: result.snapshotId } : {}),
      total: indexedObjectPageTotal(rows.length, hasMore),
      totalMode: "lower_bound",
      hasMore,
      objectIds: rows.map((row) => String(row.object_id)),
      ...nextObjectIdCursor(resultRows, limit, result.snapshotId)
    };
  }

  async getObjects(
    namespace: string,
    refs: PlatformObjectIndexObjectRef[],
    options: PlatformObjectIndexRecordLookupOptions
  ): Promise<PlatformObjectRecord[]> {
    if (!refs.length) return [];
    await this.ready();
    return this.linkReader.getObjects(namespace, refs, options);
  }

  async listLinks(
    namespace: string,
    options: PlatformObjectIndexLinkListOptions
  ): Promise<PlatformObjectLinkRecord[]> {
    await this.ready();
    return this.linkReader.listLinks(namespace, options);
  }

  async listObjectSetMembers(
    namespace: string,
    collectionKind: PlatformObjectSetMemberCollectionKind,
    objectSetId: string,
    limit = 100,
    tenantScope: PlatformTenantScope = {}
  ): Promise<PlatformObjectSetMemberRecord[]> {
    await this.ready();
    const tenant = platformTenantScope(tenantScope);
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select collection_kind, object_set_id, object_type_id, object_id, ordinal
       from platform_object_set_members
       where organization_id = $1 and space_id = $2 and namespace = $3 and collection_kind = $4 and object_set_id = $5
       order by ordinal asc
       limit $6`,
      [tenant.organizationId, tenant.spaceId, namespace, collectionKind, objectSetId, boundedLimit(limit, 100, 1000)]
    );
    return result.rows.map((row) => ({
      collectionKind: row.collection_kind as PlatformObjectSetMemberCollectionKind,
      objectSetId: String(row.object_set_id),
      ...(row.object_type_id ? { objectTypeId: String(row.object_type_id) } : {}),
      objectId: String(row.object_id),
      ordinal: Number(row.ordinal)
    }));
  }

  async hasObjectSetMember(
    namespace: string,
    collectionKind: PlatformObjectSetMemberCollectionKind,
    objectSetId: string,
    objectTypeId: string,
    objectId: string,
    tenantScope: PlatformTenantScope = {}
  ): Promise<boolean> {
    await this.ready();
    const tenant = platformTenantScope(tenantScope);
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select 1
       from platform_object_set_members
       where organization_id = $1 and space_id = $2 and namespace = $3
         and collection_kind = $4 and object_set_id = $5
         and object_type_id = $6 and object_id = $7
       limit 1`,
      [tenant.organizationId, tenant.spaceId, namespace, collectionKind, objectSetId, objectTypeId, objectId]
    );
    return result.rows.length > 0;
  }

  async queryObjectSetMembers(
    namespace: string,
    collectionKind: PlatformObjectSetMemberCollectionKind,
    objectSetId: string,
    options: PlatformObjectSetMemberListOptions = {}
  ): Promise<PlatformObjectSetMemberQueryResult> {
    await this.ready();
    const tenant = platformTenantScope(options);
    const limit = boundedLimit(options.limit ?? 100, 100, 1000);
    const { cursor, scopeKey, expectedMembershipVersion } = objectSetMemberPageRequest(namespace, collectionKind, objectSetId, options);
    const params: unknown[] = [
      tenant.organizationId,
      tenant.spaceId,
      namespace,
      collectionKind,
      objectSetId
    ];
    const where = [
      "organization_id = $1",
      "space_id = $2",
      "namespace = $3",
      "collection_kind = $4",
      "object_set_id = $5"
    ];
    if (cursor) {
      params.push(cursor.ordinal);
      where.push(`ordinal > $${params.length}`);
    }
    if (options.objectTypeId) {
      params.push(options.objectTypeId);
      where.push(`object_type_id = $${params.length}`);
    }
    const limitParam = pushParam(params, limit + 1);
    if (scopeKey) {
      const versionParam = pushParam(params, expectedMembershipVersion ?? null);
      where.push("header.membership_version is not null");
      where.push(`($${versionParam}::text is null or header.membership_version = $${versionParam})`);
    }
    const memberSql = `select collection_kind, object_set_id, object_type_id, object_id, ordinal
       from platform_object_set_members
       where ${where.join(" and ")}
       order by ordinal asc
       limit $${limitParam}`;
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      scopeKey ? `select header.membership_version, page.*
       from (select (${postgresSavedObjectSetMembershipVersionSql(5)}) as membership_version) header
       left join lateral (${memberSql}) page on true
       order by page.ordinal asc` : memberSql,
      params
    );
    const membershipVersion: string | undefined = result.rows[0]?.membership_version ?? undefined;
    assertSavedObjectSetMembershipVersion(expectedMembershipVersion, membershipVersion);
    const resultRows = scopeKey ? result.rows.filter((row) => row.ordinal !== null) : result.rows;
    const rows = resultRows.slice(0, limit);
    const hasMore = resultRows.length > limit;
    return {
      total: indexedObjectPageTotal(rows.length, hasMore),
      totalMode: "lower_bound",
      hasMore,
      limit,
      ...(options.cursor ? { cursor: options.cursor } : {}),
      members: rows.map((row) => ({
        collectionKind: row.collection_kind as PlatformObjectSetMemberCollectionKind,
        objectSetId: String(row.object_set_id),
        ...(row.object_type_id ? { objectTypeId: String(row.object_type_id) } : {}),
        objectId: String(row.object_id),
        ordinal: Number(row.ordinal)
      })),
      ...nextObjectSetMemberCursor(resultRows, limit, { scopeKey, membershipVersion })
    };
  }

  async queryObjectSetHistoryWindow(
    namespace: string,
    collectionKind: PlatformObjectSetMemberCollectionKind,
    objectSetId: string,
    options: PlatformObjectSetHistoryWindowOptions
  ): Promise<PlatformObjectSetHistoryWindowResult> {
    await this.ready();
    return queryPostgresObjectSetHistoryWindow(this.pool, namespace, collectionKind, objectSetId, options);
  }

  async getObjectSet(namespace: string, objectSetId: string, tenantScope: PlatformTenantScope = {}): Promise<PlatformObjectSetIndexRecord | null> {
    await this.ready();
    return this.getPayload<PlatformObjectSetIndexRecord>("platform_object_sets", "object_set_id", namespace, objectSetId, tenantScope);
  }

  async getSavedObjectSet(
    namespace: string,
    objectSetId: string,
    tenantScope: PlatformTenantScope = {}
  ): Promise<PlatformSavedObjectSetRecord | null> {
    await this.ready();
    return this.getPayload<PlatformSavedObjectSetRecord>("platform_saved_object_sets", "object_set_id", namespace, objectSetId, tenantScope);
  }

  async getSavedObjectSetSourceChain(namespace: string, sourceObjectSetId: string, scope: PlatformTenantScope): Promise<PlatformSavedObjectSetRecord[]> {
    await this.ready();
    const tenant = platformTenantScope(scope);
    return readPostgresSavedObjectSetSourceChain((sql, values) => queryPostgresTenant(this.pool, tenant, sql, values), tenant, namespace, sourceObjectSetId);
  }

  async listSavedObjectSets(
    namespace: string,
    limit = 100,
    tenantScope: PlatformTenantScope = {}
  ): Promise<PlatformSavedObjectSetRecord[]> {
    await this.ready();
    return this.listPayloads<PlatformSavedObjectSetRecord>(
      "platform_saved_object_sets",
      namespace,
      "updated_at desc, object_set_id desc",
      boundedLimit(limit, 100, 500),
      tenantScope
    );
  }

  async listSavedObjectSetsPage(
    namespace: string,
    options: PlatformSavedObjectSetPageOptions = {}
  ): Promise<PlatformSavedObjectSetPage> {
    await this.ready();
    const tenant = platformTenantScope(options);
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, namespace];
    const where = ["organization_id = $1", "space_id = $2", "namespace = $3"];
    if (options.cursor) {
      const updatedAtParam = params.push(options.cursor.updatedAt);
      const objectSetIdParam = params.push(options.cursor.objectSetId);
      where.push(`(
        updated_at < $${updatedAtParam}::timestamptz
        or (updated_at = $${updatedAtParam}::timestamptz and object_set_id < $${objectSetIdParam})
      )`);
    }
    const limit = boundedLimit(options.limit ?? 100, 100, 500);
    params.push(limit + 1);
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select payload, updated_at, object_set_id, ${preciseCursorTimestampSql("updated_at")}
       from platform_saved_object_sets
       where ${where.join(" and ")}
       order by updated_at desc, object_set_id desc
       limit $${params.length}`,
      params
    );
    const rows = result.rows.slice(0, limit);
    const last = result.rows.length > limit ? rows.at(-1) : undefined;
    return {
      objectSets: rows.map((row) => row.payload as PlatformSavedObjectSetRecord),
      ...(last ? { nextCursor: { updatedAt: last.cursor_timestamp ?? iso(last.updated_at), objectSetId: String(last.object_set_id) } } : {})
    };
  }

  async getObjectSetPolicy(
    namespace: string,
    policyId: string,
    tenantScope: PlatformTenantScope = {}
  ): Promise<PlatformObjectSetPolicyDescriptor | null> {
    await this.ready();
    return this.getPayload<PlatformObjectSetPolicyDescriptor>("platform_object_set_policies", "policy_id", namespace, policyId, tenantScope);
  }

  async listObjectSetPolicies(
    namespace: string,
    limit = 500,
    tenantScope: PlatformTenantScope = {}
  ): Promise<PlatformObjectSetPolicyDescriptor[]> {
    await this.ready();
    return this.listPayloads<PlatformObjectSetPolicyDescriptor>(
      "platform_object_set_policies",
      namespace,
      "updated_at desc, policy_id desc",
      boundedLimit(limit, 100, 500),
      tenantScope
    );
  }

  async listObjectSetPoliciesPage(
    namespace: string,
    options: PlatformObjectSetPolicyPageOptions = {}
  ): Promise<PlatformObjectSetPolicyPage> {
    await this.ready();
    const tenant = platformTenantScope(options);
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, namespace];
    const where = ["organization_id = $1", "space_id = $2", "namespace = $3"];
    if (options.cursor) {
      const updatedAtParam = params.push(options.cursor.updatedAt);
      const policyIdParam = params.push(options.cursor.policyId);
      where.push(`(
        updated_at < $${updatedAtParam}::timestamptz
        or (updated_at = $${updatedAtParam}::timestamptz and policy_id < $${policyIdParam})
      )`);
    }
    const limit = boundedLimit(options.limit ?? 100, 100, 500);
    params.push(limit + 1);
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select payload, updated_at, policy_id, ${preciseCursorTimestampSql("updated_at")}
       from platform_object_set_policies
       where ${where.join(" and ")}
       order by updated_at desc, policy_id desc
       limit $${params.length}`,
      params
    );
    const rows = result.rows.slice(0, limit);
    const last = result.rows.length > limit ? rows.at(-1) : undefined;
    return {
      policies: rows.map((row) => row.payload as PlatformObjectSetPolicyDescriptor),
      ...(last ? { nextCursor: { updatedAt: last.cursor_timestamp ?? iso(last.updated_at), policyId: String(last.policy_id) } } : {})
    };
  }

  getLatestSnapshot(namespace: string, tenantScope: PlatformTenantScope = {}): Promise<PlatformObjectIndexSnapshot | null> {
    return this.readSnapshot(namespace, tenantScope);
  }

  getSnapshot(namespace: string, snapshotId: string, tenantScope: PlatformTenantScope = {}): Promise<PlatformObjectIndexSnapshot | null> {
    return this.readSnapshot(namespace, tenantScope, snapshotId);
  }

  private async readSnapshot(
    namespace: string,
    tenantScope: PlatformTenantScope,
    snapshotId?: string
  ): Promise<PlatformObjectIndexSnapshot | null> {
    await this.ready();
    const tenant = platformTenantScope(tenantScope);
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select snapshots.payload || case
         when bindings.ontology_version_id is null then '{}'::jsonb
         else jsonb_build_object(
           'ontologyVersionId', bindings.ontology_version_id,
           'ontologyBoundAt', bindings.bound_at
         )
       end as payload
       from platform_object_index_snapshots snapshots
       left join platform_object_index_ontology_bindings bindings
         on bindings.organization_id = snapshots.organization_id
        and bindings.space_id = snapshots.space_id
        and bindings.namespace = snapshots.namespace
        and bindings.snapshot_id = snapshots.snapshot_id
        and bindings.is_active = true
       where snapshots.organization_id = $1 and snapshots.space_id = $2
         and snapshots.namespace = $3
         and ${snapshotId === undefined ? "snapshots.is_latest = true" : "snapshots.snapshot_id = $4"}
       limit 1`,
      [tenant.organizationId, tenant.spaceId, namespace, ...(snapshotId === undefined ? [] : [snapshotId])]
    );
    return (result.rows[0]?.payload as PlatformObjectIndexSnapshot | undefined) ?? null;
  }

  async listObjectHistory(
    namespace: string,
    objectTypeId: string,
    objectId: string,
    options: PlatformObjectIndexHistoryOptions
  ): Promise<PlatformObjectIndexHistoryPage> {
    await this.ready();
    const tenant = platformTenantScope(options);
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, namespace, `${objectTypeId}:${objectId}`];
    const where = [
      "snapshots.organization_id = $1",
      "snapshots.space_id = $2",
      "snapshots.namespace = $3",
      "snapshots.is_storage_segment = false",
      `(snapshots.indexed_at, snapshots.snapshot_id) <= (
        select latest.indexed_at, latest.snapshot_id
        from platform_object_index_snapshots latest
        where latest.organization_id = $1 and latest.space_id = $2
          and latest.namespace = $3 and latest.is_latest = true
        limit 1
      )`
    ];
    if (options.from) {
      params.push(options.from);
      where.push(`snapshots.indexed_at >= $${params.length}::timestamptz`);
    }
    if (options.to) {
      params.push(options.to);
      where.push(`snapshots.indexed_at <= $${params.length}::timestamptz`);
    }
    const cursor = decodePlatformObjectIndexHistoryCursor(options.cursor);
    if (cursor) {
      params.push(cursor.indexedAt, cursor.snapshotId);
      where.push(`(
        snapshots.indexed_at < $${params.length - 1}::timestamptz
        or (snapshots.indexed_at = $${params.length - 1}::timestamptz and snapshots.snapshot_id < $${params.length})
      )`);
    }
    const limit = boundedLimit(options.limit ?? 20, 20, 100);
    const securityPredicate = postgresObjectSecurityPredicate(options.security, params, "objects");
    params.push(limit + 1);
    const result = await queryPostgresTenant(
      this.pool,
      { ...tenant, security: options.security },
      `select snapshots.payload as snapshot_payload, snapshots.snapshot_id, snapshots.indexed_at,
              objects.payload as record_payload
       from platform_object_index_snapshots snapshots
       left join lateral (
         select objects.payload
         from platform_effective_indexed_objects_by_keys(
           snapshots.organization_id, snapshots.space_id, snapshots.namespace, snapshots.snapshot_id, array[$4]::text[]
         ) objects
         where ${securityPredicate}
       ) objects on true
       where ${where.join(" and ")}
       order by snapshots.indexed_at desc, snapshots.snapshot_id desc
       limit $${params.length}`,
      params
    );
    const rows = result.rows.slice(0, limit);
    const hasMore = result.rows.length > limit;
    const last = hasMore ? rows.at(-1) : undefined;
    return {
      entries: rows.map((row) => ({
        snapshot: {
          ...(row.snapshot_payload as PlatformObjectIndexSnapshot),
          snapshotId: String(row.snapshot_id),
          indexedAt: iso(row.indexed_at)
        },
        record: (row.record_payload as PlatformObjectRecord | null | undefined) ?? null
      })),
      hasMore,
      ...(last ? {
        nextCursor: encodePlatformObjectIndexHistoryCursor({
          indexedAt: iso(last.indexed_at),
          snapshotId: String(last.snapshot_id)
        })
      } : {})
    };
  }

  async readObjectFrame(
    namespace: string,
    refs: PlatformObjectIndexObjectRef[],
    at: string,
    options: PlatformTenantScope & { security: PlatformObjectIndexSecurityPlan }
  ): Promise<PlatformObjectIndexFrame> {
    await this.ready();
    return readPostgresObjectIndexFrame(this.pool, namespace, refs, at, options);
  }

  async compactSnapshots(
    namespace: string,
    options: { retainSnapshots?: number; limit?: number } & PlatformTenantScope = {}
  ): Promise<PlatformObjectIndexSnapshotCompactionResult> {
    await this.ready();
    return compactPostgresObjectIndexSnapshots(this.pool, namespace, options);
  }

  async listProviders(
    namespace: string,
    tenantScope: PlatformTenantScope = {}
  ): Promise<PlatformObjectProviderRegistryResponse["providers"]> {
    await this.ready();
    const tenant = platformTenantScope(tenantScope);
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select payload
       from platform_active_object_providers_view
       where organization_id = $1 and space_id = $2 and namespace = $3
       order by provider_id asc
       limit $4`,
      [tenant.organizationId, tenant.spaceId, namespace, 2000]
    );
    return result.rows.map((row) => row.payload as PlatformObjectProviderRegistryResponse["providers"][number]);
  }

  private async getPayload<T>(
    table: string,
    idColumn: string,
    namespace: string,
    id: string,
    tenantScope: PlatformTenantScope
  ): Promise<T | null> {
    const tenant = platformTenantScope(tenantScope);
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select payload
       from ${table}
       where organization_id = $1 and space_id = $2 and namespace = $3 and ${idColumn} = $4
       limit 1`,
      [tenant.organizationId, tenant.spaceId, namespace, id]
    );
    return (result.rows[0]?.payload as T | undefined) ?? null;
  }

  private async listPayloads<T>(
    table: string,
    namespace: string,
    orderBy: string,
    limit: number,
    tenantScope: PlatformTenantScope
  ): Promise<T[]> {
    const tenant = platformTenantScope(tenantScope);
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select payload
       from ${table}
       where organization_id = $1 and space_id = $2 and namespace = $3
       order by ${orderBy}
       limit $4`,
      [tenant.organizationId, tenant.spaceId, namespace, limit]
    );
    return result.rows.map((row) => row.payload as T);
  }
}
