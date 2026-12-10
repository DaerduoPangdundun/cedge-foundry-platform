import pg from "pg";
import type {
  PlatformMapObjectTileCoverage
} from "#shared/map-object-tiles";
import type { PlatformTenantScope } from "../../../../platform/tenancy/platform_tenant_scope.js";
import type { PlatformObjectIndexSecurityPlan } from "../../../../platform/objects/index/platform_object_index_persistence.js";
import { platformTenantScope } from "../../../../platform/tenancy/platform_tenant_scope.js";
import { queryPostgresTenant } from "../platform_persistence_postgres_tenant.js";

export async function getPostgresObjectSetTileCoverage(
  pool: pg.Pool,
  namespace: string,
  objectSetId: string,
  bindingIds: string[],
  tenantScope: PlatformTenantScope,
  security: PlatformObjectIndexSecurityPlan
): Promise<PlatformMapObjectTileCoverage | null> {
  const tenant = platformTenantScope(tenantScope);
  const result = await queryPostgresTenant(
    pool,
    { ...tenant, security },
    `with selected_set as (
       select object_set_id
       from platform_object_sets
       where organization_id = $1 and space_id = $2 and namespace = $3
         and object_set_id = $4
     ),
     members as (
       select member.object_type_id, member.object_id
       from platform_object_set_members member
       join selected_set selected on selected.object_set_id = member.object_set_id
       where member.organization_id = $1 and member.space_id = $2
         and member.namespace = $3 and member.collection_kind = 'object_set'
     ),
     spatial_by_object as (
       select spatial.object_type_id, spatial.object_id, count(*)::integer as feature_count
       from (
       select point.object_type_id, point.object_id
       from platform_active_indexed_object_spatial_points point
       where point.organization_id = $1 and point.space_id = $2
         and point.namespace = $3
         and point.binding_id = any($5::text[])
       union all
       select shape.object_type_id, shape.object_id
       from platform_active_indexed_object_spatial_shapes shape
       where shape.organization_id = $1 and shape.space_id = $2
         and shape.namespace = $3
         and shape.binding_id = any($5::text[])
       ) spatial
       group by spatial.object_type_id, spatial.object_id
     )
     select
       exists(select 1 from selected_set) as object_set_exists,
       count(member.object_id)::integer as object_set_members,
       count(object_record.object_id)::integer as indexed_objects,
       coalesce(sum(spatial.feature_count) filter (where object_record.object_id is not null), 0)::integer as spatial_features,
       count(spatial.object_id) filter (where object_record.object_id is not null)::integer as spatial_objects
     from members member
     left join platform_active_indexed_objects_view object_record
       on object_record.organization_id = $1 and object_record.space_id = $2
      and object_record.namespace = $3
      and object_record.object_type_id = member.object_type_id
      and object_record.object_id = member.object_id
     left join spatial_by_object spatial
       on spatial.object_type_id = member.object_type_id
      and spatial.object_id = member.object_id`,
    [tenant.organizationId, tenant.spaceId, namespace, objectSetId, bindingIds]
  );
  const row = result.rows[0];
  if (!row?.object_set_exists) return null;
  const objectSetMembers = Number(row.object_set_members);
  const indexedObjects = Number(row.indexed_objects);
  const spatialObjects = Number(row.spatial_objects);
  const spatialFeatures = Number(row.spatial_features);
  return {
    objectSetMembers,
    indexedObjects,
    spatialObjects,
    spatialFeatures,
    state: objectSetMembers === 0 || spatialObjects === objectSetMembers
      ? "available"
      : spatialObjects === 0
        ? "unavailable"
        : "partial"
  };
}
