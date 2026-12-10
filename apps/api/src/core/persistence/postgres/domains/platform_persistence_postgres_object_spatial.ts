import pg from "pg";
import type { PlatformObjectRecord } from "#shared/objects";
import {
  platformObjectSpatialPointProjectionRows,
  platformObjectSpatialShapeProjectionRows,
  platformObjectSpatialTrackProjectionRows
} from "../../../../platform/objects/spatial/platform_object_spatial_projection.js";
import { serializedPostgresJsonbBatches } from "../platform_persistence_postgres_jsonb_batches.js";

type Tenant = { organizationId: string; spaceId: string };

export async function upsertPostgresObjectSpatialPoints(
  client: pg.PoolClient,
  tenant: Tenant,
  namespace: string,
  snapshotId: string,
  records: readonly PlatformObjectRecord[]
): Promise<void> {
  for (let offset = 0; offset < records.length; offset += 1000) {
    const projectionRows = platformObjectSpatialPointProjectionRows(records.slice(offset, offset + 1000));
    for (const batch of serializedPostgresJsonbBatches(projectionRows, (row) => ({
      object_key: row.objectKey,
      object_type_id: row.objectTypeId,
      object_id: row.objectId,
      binding_id: row.bindingId,
      longitude_property_id: row.longitudePropertyId,
      latitude_property_id: row.latitudePropertyId,
      longitude: row.longitude,
      latitude: row.latitude
    }), { maxRows: 5000 })) await client.query(
      `insert into platform_indexed_object_spatial_points
        (organization_id, space_id, namespace, snapshot_id, object_key, object_type_id, object_id, binding_id,
         longitude_property_id, latitude_property_id, position)
       select $1, $2, $3, $4, rows.object_key, rows.object_type_id, rows.object_id, rows.binding_id,
              rows.longitude_property_id, rows.latitude_property_id,
              st_setsrid(st_makepoint(rows.longitude, rows.latitude), 4326)
       from jsonb_to_recordset($5::jsonb) as rows(
         object_key text, object_type_id text, object_id text, binding_id text,
         longitude_property_id text, latitude_property_id text,
         longitude double precision, latitude double precision
       )
       on conflict (organization_id, space_id, namespace, snapshot_id, object_key, binding_id)
       do update set object_type_id = excluded.object_type_id,
                     object_id = excluded.object_id,
                     longitude_property_id = excluded.longitude_property_id,
                     latitude_property_id = excluded.latitude_property_id,
                     position = excluded.position`,
      [tenant.organizationId, tenant.spaceId, namespace, snapshotId, batch.json]
    );
  }
}

export async function upsertPostgresObjectSpatialShapes(
  client: pg.PoolClient,
  tenant: Tenant,
  namespace: string,
  snapshotId: string,
  records: readonly PlatformObjectRecord[]
): Promise<void> {
  for (let offset = 0; offset < records.length; offset += 1000) {
    const projectionRows = platformObjectSpatialShapeProjectionRows(records.slice(offset, offset + 1000));
    for (const batch of serializedPostgresJsonbBatches(projectionRows, (row) => ({
      object_key: row.objectKey,
      object_type_id: row.objectTypeId,
      object_id: row.objectId,
      binding_id: row.bindingId,
      property_id: row.propertyId,
      geometry: row.geometry
    }), { maxRows: 5000 })) await client.query(
      `insert into platform_indexed_object_spatial_shapes
        (organization_id, space_id, namespace, snapshot_id, object_key, object_type_id, object_id, binding_id,
         property_id, geometry)
       select $1, $2, $3, $4, rows.object_key, rows.object_type_id, rows.object_id, rows.binding_id,
              rows.property_id,
              st_force2d(st_setsrid(st_geomfromgeojson(rows.geometry::text), 4326))
       from jsonb_to_recordset($5::jsonb) as rows(
         object_key text, object_type_id text, object_id text, binding_id text,
         property_id text, geometry jsonb
       )
       where not st_isempty(st_geomfromgeojson(rows.geometry::text))
         and st_isvalid(st_geomfromgeojson(rows.geometry::text))
       on conflict (organization_id, space_id, namespace, snapshot_id, object_key, binding_id)
       do update set object_type_id = excluded.object_type_id,
                     object_id = excluded.object_id,
                     property_id = excluded.property_id,
                     geometry = excluded.geometry`,
      [tenant.organizationId, tenant.spaceId, namespace, snapshotId, batch.json]
    );
  }
}

export async function upsertPostgresObjectSpatialTracks(
  client: pg.PoolClient,
  tenant: Tenant,
  namespace: string,
  snapshotId: string,
  records: readonly PlatformObjectRecord[]
): Promise<void> {
  for (let offset = 0; offset < records.length; offset += 1000) {
    const projectionRows = platformObjectSpatialTrackProjectionRows(records.slice(offset, offset + 1000));
    for (const batch of serializedPostgresJsonbBatches(projectionRows, (row) => ({
      object_key: row.objectKey,
      object_type_id: row.objectTypeId,
      object_id: row.objectId,
      binding_id: row.bindingId,
      latitude_time_series_property_id: row.latitudeTimeSeriesPropertyId,
      longitude_time_series_property_id: row.longitudeTimeSeriesPropertyId,
      geometry: row.geometry,
      sample_count: row.sampleCount,
      start_timestamp: row.startTimestamp,
      end_timestamp: row.endTimestamp
    }), { maxRows: 5000 })) await client.query(
      `insert into platform_indexed_object_spatial_tracks
        (organization_id, space_id, namespace, snapshot_id, object_key, object_type_id, object_id, binding_id,
         latitude_time_series_property_id, longitude_time_series_property_id, geometry, sample_count,
         start_timestamp, end_timestamp)
       select $1, $2, $3, $4, rows.object_key, rows.object_type_id, rows.object_id, rows.binding_id,
              rows.latitude_time_series_property_id, rows.longitude_time_series_property_id,
              st_force2d(st_setsrid(st_geomfromgeojson(rows.geometry::text), 4326)), rows.sample_count,
              rows.start_timestamp, rows.end_timestamp
       from jsonb_to_recordset($5::jsonb) as rows(
         object_key text, object_type_id text, object_id text, binding_id text,
         latitude_time_series_property_id text, longitude_time_series_property_id text,
         geometry jsonb, sample_count integer, start_timestamp timestamptz, end_timestamp timestamptz
       )
       where not st_isempty(st_geomfromgeojson(rows.geometry::text))
         and st_isvalid(st_geomfromgeojson(rows.geometry::text))
       on conflict (organization_id, space_id, namespace, snapshot_id, object_key, binding_id)
       do update set object_type_id = excluded.object_type_id,
                     object_id = excluded.object_id,
                     latitude_time_series_property_id = excluded.latitude_time_series_property_id,
                     longitude_time_series_property_id = excluded.longitude_time_series_property_id,
                     geometry = excluded.geometry,
                     sample_count = excluded.sample_count,
                     start_timestamp = excluded.start_timestamp,
                     end_timestamp = excluded.end_timestamp`,
      [tenant.organizationId, tenant.spaceId, namespace, snapshotId, batch.json]
    );
  }
}
