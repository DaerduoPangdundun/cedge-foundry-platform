import type pg from "pg";
import {
  ONTOLOGY_OBJECT_INDEX_REBUILD_JOB_ID_PREFIX,
  type PlatformObjectIndexOntologyCountFrame,
  type PlatformObjectIndexOntologyCountOptions,
} from "../../../../platform/objects/index/platform_object_index_persistence.js";
import { platformTenantScope } from "../../../../platform/tenancy/platform_tenant_scope.js";
import { iso } from "../platform_persistence_postgres_model.js";
import { queryPostgresTenant } from "../platform_persistence_postgres_tenant.js";
import { indexedObjectTypeCountQuery } from "./platform_persistence_postgres_object_index_query.js";

interface OntologyIndexFrameRow {
  active_ontology_version_id: string | null;
  snapshot_id: string | null;
  snapshot_ontology_version_id: string | null;
  indexed_at: Date | string | null;
  object_types: Record<string, number> | null;
  rebuild_pending: boolean;
}

export async function readPostgresActiveOntologyCounts(
  pool: pg.Pool,
  namespace: string,
  options: PlatformObjectIndexOntologyCountOptions,
): Promise<PlatformObjectIndexOntologyCountFrame> {
  const tenant = platformTenantScope(options);
  const count = indexedObjectTypeCountQuery(namespace, tenant, options);
  const jobPrefixParam = count.params.length + 1;
  const expectedVersionParam = jobPrefixParam + 1;
  // Every subquery reads the same statement snapshot, including scoped counts from the active locators.
  const result = await queryPostgresTenant<OntologyIndexFrameRow>(pool, { ...tenant, security: options.security },
    `with ontology_index_frame as materialized (
       select active.version_id as active_ontology_version_id, snapshots.snapshot_id, snapshots.indexed_at,
              coalesce(bindings.ontology_version_id, snapshots.payload ->> 'ontologyVersionId') as snapshot_ontology_version_id
       from (values ($1::text, $2::text, $3::text)) scope(organization_id, space_id, namespace)
       left join platform_ontology_active_versions active using (organization_id, space_id, namespace)
       left join platform_object_index_snapshots snapshots
         on snapshots.organization_id = scope.organization_id and snapshots.space_id = scope.space_id
         and snapshots.namespace = scope.namespace and snapshots.is_latest
       left join platform_object_index_ontology_bindings bindings
         on bindings.organization_id = scope.organization_id and bindings.space_id = scope.space_id
         and bindings.namespace = scope.namespace and bindings.snapshot_id = snapshots.snapshot_id and bindings.is_active
     )
     select frame.*,
       case when frame.active_ontology_version_id = frame.snapshot_ontology_version_id
         and ($${expectedVersionParam}::text is null or frame.active_ontology_version_id = $${expectedVersionParam}) then (
         select coalesce(jsonb_object_agg(counts.object_type_id, counts.object_count), '{}'::jsonb)
         from (${count.sql}) counts
       ) end as object_types,
       case when frame.active_ontology_version_id is not null
         and frame.active_ontology_version_id is distinct from frame.snapshot_ontology_version_id then exists (
           select 1 from platform_materialization_jobs
           where organization_id = $1 and space_id = $2 and namespace = $3
             and job_id = $${jobPrefixParam}::text || frame.active_ontology_version_id
             and status in ('queued', 'running')
       ) else false end as rebuild_pending
     from ontology_index_frame frame`,
    [...count.params, ONTOLOGY_OBJECT_INDEX_REBUILD_JOB_ID_PREFIX, options.expectedActiveOntologyVersionId ?? null]
  );
  const row = result.rows[0];
  return {
    ...(row?.active_ontology_version_id ? { activeOntologyVersionId: row.active_ontology_version_id } : {}),
    ...(row?.snapshot_id && row.indexed_at ? { snapshot: {
      snapshotId: row.snapshot_id,
      indexedAt: iso(row.indexed_at),
      ...(row.snapshot_ontology_version_id ? { ontologyVersionId: row.snapshot_ontology_version_id } : {}),
    } } : {}),
    ...(row?.object_types ? { objectTypes: row.object_types } : {}),
    rebuildPending: row?.rebuild_pending === true,
  };
}
