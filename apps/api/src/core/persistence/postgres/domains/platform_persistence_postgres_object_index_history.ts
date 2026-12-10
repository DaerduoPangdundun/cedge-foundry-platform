import pg from "pg";
import type {
  PlatformObjectIndexFrame,
  PlatformObjectIndexObjectRef,
  PlatformObjectIndexSnapshot,
  PlatformObjectSetHistoryWindowOptions,
  PlatformObjectSetHistoryWindowResult,
  PlatformObjectSetMemberCollectionKind
} from "../../../../platform/objects/index/platform_object_index_persistence.js";
import {
  encodePlatformObjectSetMemberCursor,
  platformObjectSetHistoryCoverageSummary
} from "../../../../platform/objects/index/platform_object_index_persistence.js";
import { assertObjectIndexPageSnapshot } from "../../../../platform/objects/index/platform_object_index_pagination.js";
import {
  assertSavedObjectSetMembershipVersion,
  objectSetMemberPageRequest
} from "../../../../platform/objects/index/platform_object_set_member_pagination.js";
import type { PlatformTenantScope } from "../../../../platform/tenancy/platform_tenant_scope.js";
import { platformTenantScope } from "../../../../platform/tenancy/platform_tenant_scope.js";
import type { PlatformObjectRecord } from "../../../runtime/platform_runtime_services.js";
import { envValue } from "../../../runtime/runtime_env.js";
import { boundedLimit, iso } from "../platform_persistence_postgres_model.js";
import { postgresObjectSecurityPredicate } from "../platform_object_security_sql.js";
import {
  queryPostgresTenant,
  withPostgresTenantReadSnapshot
} from "../platform_persistence_postgres_tenant.js";
import { postgresSavedObjectSetMembershipVersionSql } from "./platform_persistence_postgres_object_index_query.js";

const selectObjectIndexHistoryFrame = `select snapshots.payload, snapshots.snapshot_id, snapshots.indexed_at
  from platform_object_index_snapshots snapshots
  where snapshots.organization_id = $1
    and snapshots.space_id = $2
    and snapshots.namespace = $3
    and snapshots.is_storage_segment = false
    and snapshots.indexed_at <= $4::timestamptz
    and (snapshots.indexed_at, snapshots.snapshot_id) <= (
      select latest.indexed_at, latest.snapshot_id
      from platform_object_index_snapshots latest
      where latest.organization_id = $1
        and latest.space_id = $2
        and latest.namespace = $3
        and latest.is_latest = true
      limit 1
    )
  order by snapshots.indexed_at desc, snapshots.snapshot_id desc
  limit 1`;

export async function queryPostgresObjectSetHistoryWindow(
  pool: pg.Pool,
  namespace: string,
  collectionKind: PlatformObjectSetMemberCollectionKind,
  objectSetId: string,
  options: PlatformObjectSetHistoryWindowOptions
): Promise<PlatformObjectSetHistoryWindowResult> {
  const startedAt = Date.now();
  const spatialQueryTimeoutMs = objectIndexSpatialQueryTimeoutMs();
  return withPostgresTenantReadSnapshot(pool, options, spatialQueryTimeoutMs, (client) =>
    readPostgresObjectSetHistoryWindow(client, namespace, collectionKind, objectSetId, options, startedAt, spatialQueryTimeoutMs)
  );
}

async function readPostgresObjectSetHistoryWindow(
  client: pg.PoolClient,
  namespace: string,
  collectionKind: PlatformObjectSetMemberCollectionKind,
  objectSetId: string,
  options: PlatformObjectSetHistoryWindowOptions,
  startedAt: number,
  spatialQueryTimeoutMs: number
): Promise<PlatformObjectSetHistoryWindowResult> {
  const tenant = platformTenantScope(options);
  const { cursor, scopeKey, expectedMembershipVersion } = objectSetMemberPageRequest(namespace, collectionKind, objectSetId, options);
  const membershipVersion = scopeKey ? (await client.query<{ membership_version: string }>(
    postgresSavedObjectSetMembershipVersionSql(4),
    [tenant.organizationId, tenant.spaceId, namespace, objectSetId]
  )).rows[0]?.membership_version : undefined;
  assertSavedObjectSetMembershipVersion(expectedMembershipVersion, membershipVersion);
  const missingSavedSet = scopeKey !== undefined && membershipVersion === undefined;
  const snapshotResult = await client.query(
    selectObjectIndexHistoryFrame,
    [tenant.organizationId, tenant.spaceId, namespace, options.at]
  );
  const snapshotRow = snapshotResult.rows[0];
  if (scopeKey) assertObjectIndexPageSnapshot(cursor?.snapshotId, snapshotRow && String(snapshotRow.snapshot_id));
  const coverageParams: unknown[] = [
    tenant.organizationId,
    tenant.spaceId,
    namespace,
    collectionKind,
    objectSetId,
    snapshotRow ? String(snapshotRow.snapshot_id) : null,
    options.spatialWindow.longitudePropertyId,
    options.spatialWindow.latitudePropertyId
  ];
  const coverageWhere = [
    "members.organization_id = $1",
    "members.space_id = $2",
    "members.namespace = $3",
    "members.collection_kind = $4",
    "members.object_set_id = $5"
  ];
  if (options.objectTypeId) {
    coverageParams.push(options.objectTypeId);
    coverageWhere.push(`members.object_type_id = $${coverageParams.length}`);
  }
  if (missingSavedSet) coverageWhere.push("false");
  coverageWhere.push(postgresObjectSecurityPredicate(options.security, coverageParams, "objects"));
  const coverageResult = await client.query<{
    membership_members: number;
    snapshot_objects: number;
    spatially_eligible_objects: number;
  }>(
    `select count(*)::integer as membership_members,
            count(objects.object_key)::integer as snapshot_objects,
            count(spatial.object_key)::integer as spatially_eligible_objects
     from platform_object_set_members members
     left join platform_effective_indexed_objects($1, $2, $3, $6) objects
       on objects.organization_id = members.organization_id
      and objects.space_id = members.space_id
      and objects.namespace = members.namespace
      and objects.object_type_id = members.object_type_id
      and objects.object_id = members.object_id
     left join platform_indexed_object_spatial_points spatial
       on spatial.organization_id = objects.organization_id
      and spatial.space_id = objects.space_id
      and spatial.namespace = objects.namespace
      and spatial.snapshot_id = objects.snapshot_id
      and spatial.object_key = objects.object_key
      and spatial.longitude_property_id = $7
      and spatial.latitude_property_id = $8
     where ${coverageWhere.join(" and ")}`,
    coverageParams
  );
  const coverageRow = coverageResult.rows[0];
  const historyCoverage = platformObjectSetHistoryCoverageSummary({
    membershipMembers: Number(coverageRow?.membership_members ?? 0),
    snapshotObjects: Number(coverageRow?.snapshot_objects ?? 0),
    spatiallyEligibleObjects: Number(coverageRow?.spatially_eligible_objects ?? 0)
  });
  if (!snapshotRow) {
    const targetFeatures = Math.max(1, Math.min(options.spatialWindow.targetFeatures ?? options.limit ?? 100, 10_000));
    return {
      snapshot: null,
      page: {
        total: 0,
        totalMode: "lower_bound",
        hasMore: false,
        limit: Math.max(1, Math.min(options.limit ?? 100, 100)),
        members: []
      },
      records: [],
      spatialDensity: { matchedObjects: 0, targetFeatures, aggregationRequired: false, mode: "detail" },
      historyCoverage,
      spatialExecution: {
        engine: "postgres_postgis_grid",
        elapsedMs: Date.now() - startedAt,
        queryTimeoutMs: spatialQueryTimeoutMs
      }
    };
  }
  const snapshot: PlatformObjectIndexSnapshot = {
    ...(snapshotRow.payload as PlatformObjectIndexSnapshot),
    snapshotId: String(snapshotRow.snapshot_id),
    indexedAt: iso(snapshotRow.indexed_at)
  };
  const limit = boundedLimit(options.limit ?? 100, 100, 100);
  const params: unknown[] = [
    tenant.organizationId,
    tenant.spaceId,
    namespace,
    collectionKind,
    objectSetId,
    snapshot.snapshotId
  ];
  const where = [
    "members.organization_id = $1",
    "members.space_id = $2",
    "members.namespace = $3",
    "members.collection_kind = $4",
    "members.object_set_id = $5"
  ];
  if (cursor) {
    params.push(cursor.ordinal);
    where.push(`members.ordinal > $${params.length}`);
  }
  if (options.objectTypeId) {
    params.push(options.objectTypeId);
    where.push(`members.object_type_id = $${params.length}`);
  }
  if (missingSavedSet) where.push("false");
  params.push(options.spatialWindow.longitudePropertyId);
  const longitudePropertyParam = params.length;
  params.push(options.spatialWindow.latitudePropertyId);
  const latitudePropertyParam = params.length;
  const longitudeExpression = "st_x(spatial.position)";
  const latitudeExpression = "st_y(spatial.position)";
  params.push(options.spatialWindow.bounds.south);
  const southParam = params.length;
  params.push(options.spatialWindow.bounds.north);
  const northParam = params.length;
  params.push(options.spatialWindow.bounds.west);
  const westParam = params.length;
  params.push(options.spatialWindow.bounds.east);
  const eastParam = params.length;
  where.push(options.spatialWindow.bounds.west <= options.spatialWindow.bounds.east
    ? `spatial.position && st_makeenvelope($${westParam}, $${southParam}, $${eastParam}, $${northParam}, 4326)`
    : `(spatial.position && st_makeenvelope($${westParam}, $${southParam}, 180, $${northParam}, 4326)
        or spatial.position && st_makeenvelope(-180, $${southParam}, $${eastParam}, $${northParam}, 4326))`);
  where.push(postgresObjectSecurityPredicate(options.security, params, "objects"));
  const filterParams = [...params];
  const targetFeatures = Math.max(1, Math.min(options.spatialWindow.targetFeatures ?? limit, 10_000));
  params.push(Math.max(limit, targetFeatures) + 1);
  const result = await client.query(
    `select members.collection_kind, members.object_set_id, members.object_type_id,
            members.object_id, members.ordinal, objects.payload
     from platform_object_set_members members
     join platform_effective_indexed_objects($1, $2, $3, $6) objects
      on objects.organization_id = members.organization_id
      and objects.space_id = members.space_id
      and objects.namespace = members.namespace
      and objects.object_type_id = members.object_type_id
      and objects.object_id = members.object_id
     join platform_indexed_object_spatial_points spatial
       on spatial.organization_id = objects.organization_id
      and spatial.space_id = objects.space_id
      and spatial.namespace = objects.namespace
      and spatial.snapshot_id = objects.snapshot_id
      and spatial.object_key = objects.object_key
      and spatial.longitude_property_id = $${longitudePropertyParam}
      and spatial.latitude_property_id = $${latitudePropertyParam}
     where ${where.join(" and ")}
     order by members.ordinal asc
     limit $${params.length}`,
    params
  );
  const rows = result.rows.slice(0, limit);
  const hasMore = result.rows.length > limit;
  const last = hasMore ? rows.at(-1) : undefined;
  // The bounded lower bound is sufficient to decide whether grid aggregation is required.
  const matchedObjects = result.rows.length;
  if (matchedObjects > targetFeatures) {
    const columns = Math.max(1, Math.floor(Math.sqrt(targetFeatures)));
    const rowsCount = Math.max(1, Math.floor(targetFeatures / columns));
    const gridParams = [...filterParams, columns, rowsCount, targetFeatures];
    const columnsParam = filterParams.length + 1;
    const rowsParam = filterParams.length + 2;
    const targetParam = filterParams.length + 3;
    const longitudeFraction = options.spatialWindow.bounds.west <= options.spatialWindow.bounds.east
      ? `(spatial_longitude - $${westParam}) / nullif($${eastParam} - $${westParam}, 0)`
      : `(case when spatial_longitude >= $${westParam} then spatial_longitude - $${westParam} else spatial_longitude + 360 - $${westParam} end) / nullif($${eastParam} + 360 - $${westParam}, 0)`;
    const aggregateResult = await client.query(
      `with candidates as (
         select members.collection_kind, members.object_set_id, members.object_type_id,
                members.object_id, members.ordinal, objects.payload,
                ${longitudeExpression} as spatial_longitude,
                ${latitudeExpression} as spatial_latitude
         from platform_object_set_members members
         join platform_effective_indexed_objects($1, $2, $3, $6) objects
           on objects.organization_id = members.organization_id
          and objects.space_id = members.space_id
          and objects.namespace = members.namespace
          and objects.object_type_id = members.object_type_id
          and objects.object_id = members.object_id
         join platform_indexed_object_spatial_points spatial
           on spatial.organization_id = objects.organization_id
          and spatial.space_id = objects.space_id
          and spatial.namespace = objects.namespace
          and spatial.snapshot_id = objects.snapshot_id
          and spatial.object_key = objects.object_key
          and spatial.longitude_property_id = $${longitudePropertyParam}
          and spatial.latitude_property_id = $${latitudePropertyParam}
         where ${where.join(" and ")}
       ), gridded as (
         select candidates.*,
                greatest(0, least($${columnsParam} - 1, coalesce(floor((${longitudeFraction}) * $${columnsParam}), 0)::integer)) as grid_column,
                greatest(0, least($${rowsParam} - 1, coalesce(floor(((spatial_latitude - $${southParam}) / nullif($${northParam} - $${southParam}, 0)) * $${rowsParam}), 0)::integer)) as grid_row
         from candidates
       ), cell_counts as (
         select grid_column, grid_row, count(*)::integer as cluster_count
         from gridded
         group by grid_column, grid_row
       ), ranked as (
         select gridded.*,
                row_number() over (partition by grid_column, grid_row order by ordinal asc) as cell_rank
         from gridded
       )
       select ranked.collection_kind, ranked.object_set_id, ranked.object_type_id, ranked.object_id,
              ranked.ordinal, ranked.payload, ranked.grid_column, ranked.grid_row, cell_counts.cluster_count
       from ranked
       join cell_counts using (grid_column, grid_row)
       where cell_rank = 1
       order by ordinal asc
       limit $${targetParam}`,
      gridParams
    );
    const aggregateRows = aggregateResult.rows;
    return {
      snapshot,
      spatialDensity: {
        matchedObjects: aggregateRows.reduce((total, row) => total + Number(row.cluster_count), 0),
        targetFeatures,
        aggregationRequired: true,
        mode: "grid_representatives",
        returnedFeatures: aggregateRows.length,
        grid: { columns, rows: rowsCount }
      },
      historyCoverage,
      spatialClusters: aggregateRows.map((row) => ({
        ...(row.object_type_id ? { objectTypeId: String(row.object_type_id) } : {}),
        objectId: String(row.object_id),
        count: Number(row.cluster_count),
        cell: {
          column: Number(row.grid_column),
          row: Number(row.grid_row),
          columns,
          rows: rowsCount
        }
      })),
      spatialExecution: {
        engine: "postgres_postgis_grid",
        elapsedMs: Date.now() - startedAt,
        queryTimeoutMs: spatialQueryTimeoutMs
      },
      page: {
        total: aggregateRows.length,
        totalMode: "exact",
        hasMore: false,
        limit: targetFeatures,
        ...(options.cursor ? { cursor: options.cursor } : {}),
        members: aggregateRows.map((row) => ({
          collectionKind: row.collection_kind as PlatformObjectSetMemberCollectionKind,
          objectSetId: String(row.object_set_id),
          ...(row.object_type_id ? { objectTypeId: String(row.object_type_id) } : {}),
          objectId: String(row.object_id),
          ordinal: Number(row.ordinal)
        }))
      },
      records: aggregateRows.map((row) => row.payload as PlatformObjectRecord)
    };
  }
  return {
    snapshot,
    spatialDensity: {
      matchedObjects,
      targetFeatures,
      aggregationRequired: matchedObjects > targetFeatures,
      mode: "detail"
    },
    historyCoverage,
    spatialExecution: {
      engine: "postgres_postgis_grid",
      elapsedMs: Date.now() - startedAt,
      queryTimeoutMs: spatialQueryTimeoutMs
    },
    page: {
      total: rows.length + (hasMore ? 1 : 0),
      totalMode: "lower_bound",
      hasMore,
      limit,
      ...(options.cursor ? { cursor: options.cursor } : {}),
      ...(last ? {
        nextCursor: encodePlatformObjectSetMemberCursor({
          ordinal: Number(last.ordinal), scopeKey, membershipVersion, ...(scopeKey ? { snapshotId: snapshot.snapshotId } : {})
        })
      } : {}),
      members: rows.map((row) => ({
        collectionKind: row.collection_kind as PlatformObjectSetMemberCollectionKind,
        objectSetId: String(row.object_set_id),
        ...(row.object_type_id ? { objectTypeId: String(row.object_type_id) } : {}),
        objectId: String(row.object_id),
        ordinal: Number(row.ordinal)
      }))
    },
    records: rows.map((row) => row.payload as PlatformObjectRecord)
  };
}

export async function readPostgresObjectIndexFrame(
  pool: pg.Pool,
  namespace: string,
  refs: PlatformObjectIndexObjectRef[],
  at: string,
  options: PlatformTenantScope & { security: import("../../../../platform/objects/index/platform_object_index_persistence.js").PlatformObjectIndexSecurityPlan }
): Promise<PlatformObjectIndexFrame> {
  const tenant = platformTenantScope(options);
  const recordParams: unknown[] = [tenant.organizationId, tenant.spaceId, namespace, at];
  const objectKeys = Array.from(new Set(refs.map((ref) => `${ref.objectTypeId}:${ref.objectId}`)));
  let recordRows = "";
  if (objectKeys.length) {
    recordParams.push(objectKeys);
    const securityPredicate = postgresObjectSecurityPredicate(options.security, recordParams, "objects");
    recordRows = `union all
      select 1, objects.object_key, null, null, null, objects.payload
      from frame
      cross join lateral platform_effective_indexed_objects_by_keys($1, $2, $3, frame.snapshot_id, $5::text[]) objects
      where ${securityPredicate}`;
  }
  // The frame header and effective objects must share one MVCC view during retention or compaction.
  const result = await queryPostgresTenant<{
    snapshot_id: string;
    indexed_at: string | Date;
    snapshot_payload: PlatformObjectIndexSnapshot;
    record_payload: PlatformObjectRecord;
  }>(
    pool,
    { ...tenant, security: options.security },
    `with frame as materialized (${selectObjectIndexHistoryFrame})
     select 0 as row_order, null::text as object_key, frame.snapshot_id, frame.indexed_at,
            frame.payload as snapshot_payload, null::jsonb as record_payload
     from frame
     ${recordRows}
     order by row_order, object_key`,
    recordParams
  );
  const [snapshotRow, ...records] = result.rows;
  if (!snapshotRow) return { snapshot: null, records: [] };
  return {
    snapshot: {
      ...snapshotRow.snapshot_payload,
      snapshotId: snapshotRow.snapshot_id,
      indexedAt: iso(snapshotRow.indexed_at)
    },
    records: records.map((row) => row.record_payload)
  };
}

function objectIndexSpatialQueryTimeoutMs(): number {
  return boundedEnvInteger("PLATFORM_OBJECT_INDEX_SPATIAL_QUERY_TIMEOUT_MS", 5_000, 100, 30_000);
}

function boundedEnvInteger(
  envName: string,
  defaultValue: number,
  minimum: number,
  maximum: number
): number {
  const parsed = Number(envValue(envName));
  if (!Number.isFinite(parsed)) return defaultValue;
  return Math.max(minimum, Math.min(Math.floor(parsed), maximum));
}
