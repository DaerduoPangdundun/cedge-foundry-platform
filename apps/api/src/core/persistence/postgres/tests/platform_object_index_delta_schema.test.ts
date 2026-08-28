import assert from "node:assert/strict";
import test from "node:test";
import { readConsolidatedBaselineModule } from "./schema_test_support.js";

const spatialTrackSchema = readConsolidatedBaselineModule("93_object_index_spatial_tracks.sql");
const immutableReferenceSchema = readConsolidatedBaselineModule("98_object_index_immutable_reference_compaction.sql");
const schema = readConsolidatedBaselineModule("89_object_index_z_project_delta_layers.sql");
const activeSearchSchema = readConsolidatedBaselineModule("89_object_index_zz_active_search_candidates.sql");
const vacuumLatencySchema = readConsolidatedBaselineModule("89_object_index_zzz_vacuum_latency.sql");
const snapshotReferenceSchema = readConsolidatedBaselineModule("89_object_index_zzzz_snapshot_references.sql");
const effectiveKeyLookupSchema = readConsolidatedBaselineModule("89_object_index_zzzzz_effective_key_lookup.sql");
const effectiveLocationSchema = readConsolidatedBaselineModule("89_object_index_zzzzzz_effective_location_width.sql");
const snapshotSealSchema = readConsolidatedBaselineModule("89_object_index_zzzzzzz_snapshot_seals.sql");

test("Object Index squash resolves providers and links through immutable physical references", () => {
  for (const token of [
    "platform_object_index_snapshot_provider_refs",
    "platform_object_index_snapshot_link_refs",
    "platform_object_index_snapshot_provider_refs_physical_fk",
    "platform_object_index_snapshot_link_refs_physical_fk",
    "providerReferenceCompacted",
    "linkReferenceCompacted",
    "create or replace function platform_effective_object_providers",
    "create or replace function platform_effective_object_links",
    "force row level security"
  ]) {
    assert.match(immutableReferenceSchema, new RegExp(token));
  }
  assert.match(immutableReferenceSchema, /references platform_object_providers/);
  assert.match(immutableReferenceSchema, /references platform_object_links/);
  assert.match(immutableReferenceSchema, /set row_security = off/);
});

test("Object Index cold-bootstrap ANALYZE is owner-scoped, serialized, and bounded", () => {
  const functionBody = schema.match(
    /create or replace function platform_analyze_object_index_cold_bootstrap\(\)([\s\S]*?)\n\$\$;/
  )?.[1] ?? "";
  assert.match(functionBody, /security definer/);
  assert.match(functionBody, /set search_path = pg_catalog, public/);
  assert.match(functionBody, /set row_security = off/);
  assert.equal((functionBody.match(/last_analyze is null and stats\.last_autoanalyze is null/g) ?? []).length, 2);
  assert.match(functionBody, /pg_advisory_xact_lock/);
  assert.match(functionBody, /object-index:cold-bootstrap-analyze/);
  for (const table of [
    "platform_indexed_objects",
    "platform_object_providers",
    "platform_object_links",
    "platform_indexed_object_spatial_points",
    "platform_indexed_object_spatial_shapes",
    "platform_active_indexed_objects",
    "platform_active_object_providers",
    "platform_active_object_links"
  ]) {
    assert.match(functionBody, new RegExp(`analyze[\\s\\S]*public\\.${table}`));
  }
  assert.match(schema, /revoke all on function platform_analyze_object_index_cold_bootstrap\(\) from public/);
  assert.match(schema, /grant execute on function platform_analyze_object_index_cold_bootstrap\(\) to foundry_platform_app/);
});

test("Object Index tenant search filters physical candidates before active locator joins", () => {
  assert.doesNotMatch(activeSearchSchema, /platform_active_indexed_objects_view/);
  for (const name of [
    "platform_search_indexed_object_keys_like",
    "platform_search_indexed_object_keys_regex",
    "platform_search_indexed_object_keys_fuzzy"
  ]) {
    const body = activeSearchSchema.match(
      new RegExp(`create or replace function ${name}\\([\\s\\S]*?\\n\\$\\$;`)
    )?.[0] ?? "";
    assert.match(body, /from public\.platform_indexed_objects candidates/);
    assert.match(body, /join public\.platform_active_indexed_objects active/);
    assert.match(body, /active\.snapshot_id = candidates\.snapshot_id/);
    assert.match(body, /latest\.snapshot_id = target_snapshot_id/);
    assert.match(body, /latest\.is_latest = true/);
  }
});

test("Object Index churn tables keep aggressive vacuum and physical tail reclaim", () => {
  for (const table of [
    "platform_object_index_snapshots",
    "platform_object_providers",
    "platform_indexed_objects",
    "platform_object_links",
    "platform_indexed_object_spatial_points",
    "platform_indexed_object_spatial_shapes",
    "platform_active_indexed_objects",
    "platform_active_object_providers",
    "platform_active_object_links"
  ]) {
    assert.match(vacuumLatencySchema, new RegExp(`'${table}'`));
  }
  assert.match(vacuumLatencySchema, /vacuum_truncate = on/);
  assert.match(vacuumLatencySchema, /autovacuum_vacuum_scale_factor = 0\.02/);
  assert.match(vacuumLatencySchema, /autovacuum_analyze_scale_factor = 0\.01/);
  assert.match(vacuumLatencySchema, /autovacuum_vacuum_insert_scale_factor = 0\.02/);
});

test("Object Index compacted snapshots resolve narrow physical object references", () => {
  assert.match(snapshotReferenceSchema, /create table if not exists platform_object_index_snapshot_object_refs/);
  assert.match(snapshotReferenceSchema, /logical_snapshot_id text not null/);
  assert.match(snapshotReferenceSchema, /physical_snapshot_id text not null/);
  assert.match(snapshotReferenceSchema, /platform_object_index_snapshot_object_refs_logical_fk/);
  assert.match(snapshotReferenceSchema, /platform_object_index_snapshot_object_refs_physical_fk/);
  assert.match(snapshotReferenceSchema, /on update cascade on delete restrict/);
  assert.match(snapshotReferenceSchema, /is_storage_segment boolean not null default false/);
  assert.match(snapshotReferenceSchema, /not \(is_latest and is_storage_segment\)/);
  assert.match(snapshotReferenceSchema, /join public\.platform_object_index_snapshot_object_refs refs/);
  assert.match(snapshotReferenceSchema, /refs\.logical_snapshot_id = chain\.snapshot_id/);
  assert.match(snapshotReferenceSchema, /objects\.snapshot_id = refs\.physical_snapshot_id/);
  assert.match(snapshotReferenceSchema, /parent\.is_storage_segment = false/);
  assert.match(snapshotReferenceSchema, /force row level security/);
});

test("Object Index historical point reads prune physical resolution by requested keys", () => {
  assert.match(effectiveKeyLookupSchema, /platform_effective_indexed_objects_by_keys/);
  assert.match(effectiveKeyLookupSchema, /target_object_keys text\[\]/);
  assert.equal((effectiveKeyLookupSchema.match(/object_key = any\(target_object_keys\)/g) ?? []).length, 2);
  assert.match(effectiveKeyLookupSchema, /security definer/);
  assert.match(effectiveKeyLookupSchema, /set row_security = off/);
  assert.match(effectiveKeyLookupSchema, /target_organization_id = public\.platform_current_organization_id\(\)/);
  assert.match(effectiveKeyLookupSchema, /revoke all on function platform_effective_indexed_objects_by_keys/);
  assert.match(effectiveKeyLookupSchema, /grant execute on function platform_effective_indexed_objects_by_keys/);
});

test("Object Index effective resolution sorts narrow locations before fetching payloads", () => {
  assert.match(effectiveLocationSchema, /platform_effective_indexed_object_locations/);
  assert.match(effectiveLocationSchema, /returns table \(object_key text, physical_snapshot_id text\)/);
  assert.match(effectiveLocationSchema, /resolved_locations as/);
  assert.match(effectiveLocationSchema, /select distinct on \(resolved\.object_key\)/);
  assert.equal((effectiveLocationSchema.match(/object_key = any\(target_object_keys\)/g) ?? []).length, 2);
  assert.match(effectiveLocationSchema, /target_organization_id = public\.platform_current_organization_id\(\)/);
  assert.doesNotMatch(effectiveLocationSchema, /objects as object_row/);
  assert.equal((effectiveLocationSchema.match(/platform_effective_indexed_object_locations\(/g) ?? []).length, 5);
  assert.match(effectiveLocationSchema, /target_snapshot_id, target_object_keys/);
  assert.match(effectiveLocationSchema, /revoke all on function platform_effective_indexed_object_locations/);
  assert.match(effectiveLocationSchema, /grant execute on function platform_effective_indexed_object_locations/);
});

test("Object Index published snapshot generations are sealed against direct child mutation", () => {
  assert.match(snapshotSealSchema, /add column if not exists sealed_at timestamptz/);
  assert.match(snapshotSealSchema, /check \(not is_latest or sealed_at is not null\)/);
  assert.match(snapshotSealSchema, /platform_guard_sealed_object_index_child/);
  assert.match(snapshotSealSchema, /platform_guard_sealed_object_index_spatial_child/);
  assert.match(snapshotSealSchema, /snapshots\.sealed_at is not null and snapshots\.is_storage_segment = false/);
  assert.match(snapshotSealSchema, /errcode = '55000'/);
  for (const table of [
    "platform_object_providers",
    "platform_indexed_objects",
    "platform_object_links",
    "platform_indexed_object_spatial_points",
    "platform_indexed_object_spatial_shapes"
  ]) {
    assert.match(snapshotSealSchema, new RegExp(`'${table}'`));
  }
});

test("Object Index spatial tracks are indexed, tenant-isolated, active-scoped, and sealed", () => {
  assert.match(spatialTrackSchema, /create table if not exists platform_indexed_object_spatial_tracks/);
  assert.match(spatialTrackSchema, /geometry geometry\(Geometry, 4326\) not null/);
  assert.match(spatialTrackSchema, /geometrytype\(geometry\) in \('POINT', 'LINESTRING'\)/);
  assert.match(spatialTrackSchema, /latitude_time_series_property_id/);
  assert.match(spatialTrackSchema, /longitude_time_series_property_id/);
  assert.match(spatialTrackSchema, /using gist/);
  assert.match(spatialTrackSchema, /enable row level security/);
  assert.match(spatialTrackSchema, /force row level security/);
  assert.match(spatialTrackSchema, /platform_current_organization_id\(\)/);
  assert.match(spatialTrackSchema, /platform_current_space_id\(\)/);
  assert.match(spatialTrackSchema, /platform_guard_sealed_object_index_spatial_child\(\)/);
  assert.match(spatialTrackSchema, /create or replace view platform_active_indexed_object_spatial_tracks/);
  assert.match(spatialTrackSchema, /join platform_indexed_object_spatial_tracks tracks/);
  assert.match(spatialTrackSchema, /public\.platform_indexed_object_spatial_tracks/);
  assert.match(spatialTrackSchema, /autovacuum_vacuum_scale_factor = 0\.02/);
});
