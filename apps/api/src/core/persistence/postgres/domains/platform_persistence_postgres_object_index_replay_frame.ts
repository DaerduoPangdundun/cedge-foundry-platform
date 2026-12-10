import type pg from "pg";
import type { ResolvedPlatformTenantScope } from "../../../../platform/tenancy/platform_tenant_scope.js";

export async function copyPostgresHistoricalObjectIndexFrame(
  client: pg.PoolClient,
  tenant: ResolvedPlatformTenantScope,
  namespace: string,
  baseSnapshotId: string,
  snapshotId: string
): Promise<void> {
  const params = [tenant.organizationId, tenant.spaceId, namespace, baseSnapshotId, snapshotId];
  await client.query(
    `insert into platform_object_providers
      (organization_id, space_id, namespace, snapshot_id, provider_id, object_type_id, data_source_id, mode, payload, updated_at)
     select organization_id, space_id, namespace, $5, provider_id, object_type_id, data_source_id, mode, payload, updated_at
     from public.platform_effective_object_providers($1, $2, $3, $4)`,
    params
  );
  // A logical frame can inherit its rows from several physical generations.
  // Spatial rows follow the same effective object, including its physical snapshot ID.
  await client.query(
    `with effective_objects as materialized (
       select organization_id, space_id, namespace, snapshot_id, object_key, object_type_id, object_id,
              display_name, data_source_id, provider_id, search_text, updated_at, record_data, source_context, record_flags
       from public.platform_effective_indexed_objects($1, $2, $3, $4)
     ), copied_objects as (
       insert into platform_indexed_objects
         (organization_id, space_id, namespace, snapshot_id, object_key, object_type_id, object_id, display_name,
          data_source_id, provider_id, search_text, updated_at, record_data, source_context, record_flags)
       select organization_id, space_id, namespace, $5, object_key, object_type_id, object_id, display_name,
              data_source_id, provider_id, search_text, updated_at, record_data, source_context, record_flags
       from effective_objects
       returning object_key
     ), copy_points as (
       insert into platform_indexed_object_spatial_points
         (organization_id, space_id, namespace, snapshot_id, object_key, object_type_id, object_id, binding_id,
          longitude_property_id, latitude_property_id, position)
       select points.organization_id, points.space_id, points.namespace, $5, points.object_key, points.object_type_id,
              points.object_id, points.binding_id, points.longitude_property_id, points.latitude_property_id, points.position
       from effective_objects
       join copied_objects using (object_key)
       join platform_indexed_object_spatial_points points using (organization_id, space_id, namespace, snapshot_id, object_key)
     ), copy_shapes as (
       insert into platform_indexed_object_spatial_shapes
         (organization_id, space_id, namespace, snapshot_id, object_key, object_type_id, object_id, binding_id,
          property_id, geometry)
       select shapes.organization_id, shapes.space_id, shapes.namespace, $5, shapes.object_key, shapes.object_type_id,
              shapes.object_id, shapes.binding_id, shapes.property_id, shapes.geometry
       from effective_objects
       join copied_objects using (object_key)
       join platform_indexed_object_spatial_shapes shapes using (organization_id, space_id, namespace, snapshot_id, object_key)
     )
     insert into platform_indexed_object_spatial_tracks
       (organization_id, space_id, namespace, snapshot_id, object_key, object_type_id, object_id, binding_id,
        latitude_time_series_property_id, longitude_time_series_property_id, geometry, sample_count, start_timestamp, end_timestamp)
     select tracks.organization_id, tracks.space_id, tracks.namespace, $5, tracks.object_key, tracks.object_type_id,
            tracks.object_id, tracks.binding_id, tracks.latitude_time_series_property_id, tracks.longitude_time_series_property_id,
            tracks.geometry, tracks.sample_count, tracks.start_timestamp, tracks.end_timestamp
     from effective_objects
     join copied_objects using (object_key)
     join platform_indexed_object_spatial_tracks tracks using (organization_id, space_id, namespace, snapshot_id, object_key)`,
    params
  );
  await client.query(
    `insert into platform_object_links
      (organization_id, space_id, namespace, snapshot_id, link_key, source_object_type_id, source_object_id, link_type_id,
       target_object_id, target_object_type_id, updated_at, record_extra, record_updated_at, updated_at_present, target_type_present)
     select organization_id, space_id, namespace, $5, link_key, source_object_type_id, source_object_id, link_type_id,
            target_object_id, target_object_type_id, updated_at, record_extra, record_updated_at, updated_at_present, target_type_present
     from public.platform_effective_object_links($1, $2, $3, $4)`,
    params
  );
}
