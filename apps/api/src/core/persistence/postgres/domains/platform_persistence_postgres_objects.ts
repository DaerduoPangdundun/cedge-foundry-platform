import pg from "pg";
import type { PlatformObjectRecord } from "#shared/objects";
import type {
  PlatformObjectIndexAppendHistoricalProjectOperation,
  PlatformObjectIndexBindOntologyOperation,
  PlatformObjectIndexReplaceProjectOperation,
  PlatformObjectIndexReplaceOperation
} from "../../../../platform/objects/platform_object_index_persistence.js";
import { envValue } from "../../../runtime/runtime_env.js";
import { TRUSTED_OBJECT_INDEX_MAINTENANCE_SECURITY } from "../../../../platform/objects/platform_object_index_security_plan.js";
import { setPostgresTenantContext } from "../platform_persistence_postgres_tenant.js";
import {
  serializedPostgresJsonbBatches,
  serializedPostgresJsonbValue
} from "../platform_persistence_postgres_jsonb_batches.js";
import { copyPostgresObjectIndexObjects } from "./platform_persistence_postgres_object_index_copy.js";
import {
  upsertPostgresObjectSpatialPoints,
  upsertPostgresObjectSpatialShapes,
  upsertPostgresObjectSpatialTracks
} from "./platform_persistence_postgres_object_spatial.js";
import {
  platformObjectIndexPropertyText,
  platformObjectIndexSearchText
} from "./platform_persistence_postgres_object_index_text.js";

type Tenant = { organizationId: string; spaceId: string };

async function activatePostgresObjectIndexOntologyBinding(
  client: pg.PoolClient,
  tenant: Tenant,
  namespace: string,
  snapshotId: string,
  ontologyVersionId: string | undefined,
  contentSignature: string | undefined,
  boundAt: string
): Promise<void> {
  if (!ontologyVersionId) return;
  await client.query(
    `update platform_object_index_ontology_bindings
     set is_active = false
     where organization_id = $1 and space_id = $2 and namespace = $3 and is_active = true
       and not (ontology_version_id = $4 and snapshot_id = $5)`,
    [tenant.organizationId, tenant.spaceId, namespace, ontologyVersionId, snapshotId]
  );
  await client.query(
    `insert into platform_object_index_ontology_bindings
      (organization_id, space_id, namespace, ontology_version_id, snapshot_id, content_signature, bound_at, is_active)
     values ($1, $2, $3, $4, $5, $6, $7::timestamptz, true)
     on conflict (organization_id, space_id, namespace, ontology_version_id)
     do update set snapshot_id = excluded.snapshot_id,
                   content_signature = excluded.content_signature,
                   bound_at = excluded.bound_at,
                   is_active = true`,
    [
      tenant.organizationId,
      tenant.spaceId,
      namespace,
      ontologyVersionId,
      snapshotId,
      contentSignature ?? null,
      boundAt
    ]
  );
}

async function replacePostgresActiveObjectIndex(
  client: pg.PoolClient,
  tenant: Tenant,
  namespace: string,
  snapshotId: string
): Promise<void> {
  await client.query(
    `delete from platform_active_object_links
     where organization_id = $1 and space_id = $2 and namespace = $3`,
    [tenant.organizationId, tenant.spaceId, namespace]
  );
  await client.query(
    `delete from platform_active_indexed_objects
     where organization_id = $1 and space_id = $2 and namespace = $3`,
    [tenant.organizationId, tenant.spaceId, namespace]
  );
  await client.query(
    `delete from platform_active_object_providers
     where organization_id = $1 and space_id = $2 and namespace = $3`,
    [tenant.organizationId, tenant.spaceId, namespace]
  );
  await client.query(
    `insert into platform_active_indexed_objects
      (organization_id, space_id, namespace, object_key, object_type_id, snapshot_id, data_source_id, replacement_scope)
     select organization_id, space_id, namespace, object_key, object_type_id, snapshot_id, data_source_id,
            case when starts_with(coalesce(data_source_id, ''), 'dataset:') and split_part(data_source_id, ':', 2) <> ''
                 then 'dataset:' || split_part(data_source_id, ':', 2) || ':' end
     from platform_indexed_objects
     where organization_id = $1 and space_id = $2 and namespace = $3 and snapshot_id = $4`,
    [tenant.organizationId, tenant.spaceId, namespace, snapshotId]
  );
  await client.query(
    `insert into platform_active_object_providers
      (organization_id, space_id, namespace, provider_id, snapshot_id, data_source_id, replacement_scope)
     select organization_id, space_id, namespace, provider_id, snapshot_id, data_source_id,
            case when starts_with(data_source_id, 'dataset:') and split_part(data_source_id, ':', 2) <> ''
                 then 'dataset:' || split_part(data_source_id, ':', 2) || ':' end
     from platform_object_providers
     where organization_id = $1 and space_id = $2 and namespace = $3 and snapshot_id = $4`,
    [tenant.organizationId, tenant.spaceId, namespace, snapshotId]
  );
  await client.query(
    `insert into platform_active_object_links
      (organization_id, space_id, namespace, link_key, snapshot_id, source_object_key, source_data_source_id, replacement_scope)
     select links.organization_id, links.space_id, links.namespace, links.link_key, links.snapshot_id,
            links.source_object_type_id || ':' || links.source_object_id, source.data_source_id,
            case when starts_with(coalesce(source.data_source_id, ''), 'dataset:') and split_part(source.data_source_id, ':', 2) <> ''
                 then 'dataset:' || split_part(source.data_source_id, ':', 2) || ':' end
     from platform_object_links links
     left join platform_indexed_objects source
       on source.organization_id = links.organization_id and source.space_id = links.space_id
      and source.namespace = links.namespace and source.snapshot_id = links.snapshot_id
      and source.object_type_id = links.source_object_type_id and source.object_id = links.source_object_id
     where links.organization_id = $1 and links.space_id = $2 and links.namespace = $3 and links.snapshot_id = $4`,
    [tenant.organizationId, tenant.spaceId, namespace, snapshotId]
  );
}

async function replacePostgresActiveProjectObjectIndex(
  client: pg.PoolClient,
  tenant: Tenant,
  namespace: string,
  snapshotId: string,
  projectDataSourcePrefix: string
): Promise<void> {
  const scopeParams = [tenant.organizationId, tenant.spaceId, namespace, projectDataSourcePrefix];
  const insertParams = [tenant.organizationId, tenant.spaceId, namespace, snapshotId];
  const linkParams = [...scopeParams, snapshotId];
  await client.query(
    `delete from platform_active_object_links
     where organization_id = $1 and space_id = $2 and namespace = $3
       and replacement_scope = $4`,
    scopeParams
  );
  await client.query(
    `delete from platform_active_indexed_objects
     where organization_id = $1 and space_id = $2 and namespace = $3
       and replacement_scope = $4`,
    scopeParams
  );
  await client.query(
    `delete from platform_active_object_providers
     where organization_id = $1 and space_id = $2 and namespace = $3
       and replacement_scope = $4`,
    scopeParams
  );
  await client.query(
    `insert into platform_active_indexed_objects
      (organization_id, space_id, namespace, object_key, object_type_id, snapshot_id, data_source_id, replacement_scope)
     select organization_id, space_id, namespace, object_key, object_type_id, snapshot_id, data_source_id, $5
     from platform_indexed_objects
     where organization_id = $1 and space_id = $2 and namespace = $3 and snapshot_id = $4
     on conflict (organization_id, space_id, namespace, object_key)
     do update set object_type_id = excluded.object_type_id, snapshot_id = excluded.snapshot_id, data_source_id = excluded.data_source_id,
                   replacement_scope = excluded.replacement_scope`,
    [...insertParams, projectDataSourcePrefix]
  );
  await client.query(
    `insert into platform_active_object_providers
      (organization_id, space_id, namespace, provider_id, snapshot_id, data_source_id, replacement_scope)
     select organization_id, space_id, namespace, provider_id, snapshot_id, data_source_id, $5
     from platform_object_providers
     where organization_id = $1 and space_id = $2 and namespace = $3 and snapshot_id = $4
     on conflict (organization_id, space_id, namespace, provider_id)
     do update set snapshot_id = excluded.snapshot_id, data_source_id = excluded.data_source_id,
                   replacement_scope = excluded.replacement_scope`,
    [...insertParams, projectDataSourcePrefix]
  );
  await client.query(
    `insert into platform_active_object_links
      (organization_id, space_id, namespace, link_key, snapshot_id, source_object_key, source_data_source_id, replacement_scope)
     select links.organization_id, links.space_id, links.namespace, links.link_key, links.snapshot_id,
            links.source_object_type_id || ':' || links.source_object_id,
            coalesce(source.data_source_id, $4), $4
     from platform_object_links links
     left join platform_indexed_objects source
       on source.organization_id = links.organization_id and source.space_id = links.space_id
      and source.namespace = links.namespace and source.snapshot_id = links.snapshot_id
      and source.object_type_id = links.source_object_type_id and source.object_id = links.source_object_id
     where links.organization_id = $1 and links.space_id = $2 and links.namespace = $3 and links.snapshot_id = $5
     on conflict (organization_id, space_id, namespace, link_key)
     do update set snapshot_id = excluded.snapshot_id,
                   source_object_key = excluded.source_object_key,
                   source_data_source_id = excluded.source_data_source_id,
                   replacement_scope = excluded.replacement_scope`,
    linkParams
  );
}

export async function bindPostgresObjectIndexOntology(
  client: pg.PoolClient,
  operation: PlatformObjectIndexBindOntologyOperation
): Promise<void> {
  const tenant = await setPostgresTenantContext(client, {
    ...operation,
    security: TRUSTED_OBJECT_INDEX_MAINTENANCE_SECURITY
  });
  await client.query(
    `select pg_advisory_xact_lock(hashtext($1), hashtext($2 || ':' || $3 || ':object-index'))`,
    [tenant.organizationId, tenant.spaceId, operation.namespace]
  );
  const latest = await client.query(
    `select snapshot_id, payload
     from platform_object_index_snapshots
     where organization_id = $1 and space_id = $2 and namespace = $3 and is_latest = true
     limit 1`,
    [tenant.organizationId, tenant.spaceId, operation.namespace]
  );
  const latestSnapshotId = latest.rows[0]?.snapshot_id ? String(latest.rows[0].snapshot_id) : null;
  if (latestSnapshotId !== operation.expectedLatestSnapshotId) {
    throw new Error(
      `object index ontology binding base changed: expected ${operation.expectedLatestSnapshotId}, got ${latestSnapshotId ?? "none"}`
    );
  }
  const contentSignature = (latest.rows[0]?.payload as { contentSignature?: unknown } | undefined)?.contentSignature;
  if (contentSignature !== operation.contentSignature) {
    throw new Error("object index ontology binding content signature changed");
  }
  await activatePostgresObjectIndexOntologyBinding(
    client,
    tenant,
    operation.namespace,
    operation.expectedLatestSnapshotId,
    operation.ontologyVersionId,
    operation.contentSignature,
    operation.boundAt
  );
}

export async function replacePostgresObjectIndex(
  client: pg.PoolClient,
  operation: PlatformObjectIndexReplaceOperation
): Promise<void> {
  const tenant = await setPostgresTenantContext(client, {
    ...operation,
    security: TRUSTED_OBJECT_INDEX_MAINTENANCE_SECURITY
  });
  const snapshotId = operation.snapshot.snapshotId;

  // Stage the immutable parent before its provider/object/link rows. Tenant
  // reference integrity intentionally keeps these foreign keys immediate, so
  // children must never be written against an unpublished snapshot id.
  await client.query(
    `insert into platform_object_index_snapshots
      (organization_id, space_id, namespace, snapshot_id, is_latest, indexed_at, total_objects, total_links, payload, sealed_at)
     values ($1, $2, $3, $4, false, $5::timestamptz, $6, $7, $8::jsonb, null)
     on conflict (organization_id, space_id, namespace, snapshot_id)
     do update set indexed_at = excluded.indexed_at,
                   total_objects = excluded.total_objects,
                   total_links = excluded.total_links,
                   payload = excluded.payload
     where platform_object_index_snapshots.sealed_at is null`,
    [
      tenant.organizationId,
      tenant.spaceId,
      operation.namespace,
      snapshotId,
      operation.snapshot.indexedAt,
      operation.snapshot.totalObjects,
      operation.snapshot.totalLinks,
      serializedPostgresJsonbValue(operation.snapshot, { valueLabel: "Object Index snapshot" }).json
    ]
  );

  await upsertPostgresObjectIndexProviders(
    client, tenant, operation.namespace, snapshotId, operation.providers, operation.indexedAt
  );
  await upsertPostgresObjectIndexObjects(
    client, tenant, operation.namespace, snapshotId, operation.objects, operation.indexedAt
  );

  await client.query(
    `delete from platform_indexed_object_spatial_points
     where organization_id = $1 and space_id = $2 and namespace = $3 and snapshot_id = $4`,
    [tenant.organizationId, tenant.spaceId, operation.namespace, snapshotId]
  );
  await client.query(
    `delete from platform_indexed_object_spatial_shapes
     where organization_id = $1 and space_id = $2 and namespace = $3 and snapshot_id = $4`,
    [tenant.organizationId, tenant.spaceId, operation.namespace, snapshotId]
  );
  await client.query(
    `delete from platform_indexed_object_spatial_tracks
     where organization_id = $1 and space_id = $2 and namespace = $3 and snapshot_id = $4`,
    [tenant.organizationId, tenant.spaceId, operation.namespace, snapshotId]
  );
  await upsertPostgresObjectSpatialPoints(client, tenant, operation.namespace, snapshotId, operation.objects);
  await upsertPostgresObjectSpatialShapes(client, tenant, operation.namespace, snapshotId, operation.objects);
  await upsertPostgresObjectSpatialTracks(client, tenant, operation.namespace, snapshotId, operation.objects);

  await upsertPostgresObjectIndexLinks(
    client, tenant, operation.namespace, snapshotId, operation.links
  );

  // Staging writes are isolated by snapshot_id and remain invisible through
  // the active locator tables. Acquire the namespace-wide publication lock
  // only for the pointer/locator flip, rather than holding it while encoding,
  // copying, and spatially indexing the complete snapshot.
  await client.query(
    `select pg_advisory_xact_lock(hashtext($1), hashtext($2 || ':' || $3 || ':object-index'))`,
    [tenant.organizationId, tenant.spaceId, operation.namespace]
  );
  const latest = await client.query(
    `select snapshot_id, indexed_at
       from platform_object_index_snapshots
      where organization_id = $1 and space_id = $2 and namespace = $3 and is_latest = true
      limit 1`,
    [tenant.organizationId, tenant.spaceId, operation.namespace]
  );
  const latestSnapshotId = latest.rows[0]?.snapshot_id ? String(latest.rows[0].snapshot_id) : undefined;
  const latestIndexedAt = latest.rows[0]?.indexed_at
    ? new Date(latest.rows[0].indexed_at as string | Date).getTime()
    : Number.NEGATIVE_INFINITY;
  const requestedIndexedAt = new Date(operation.indexedAt).getTime();
  if (latestSnapshotId !== snapshotId
    && Number.isFinite(latestIndexedAt)
    && Number.isFinite(requestedIndexedAt)
    && latestIndexedAt > requestedIndexedAt) {
    throw new Error(
      `object index full replacement is older than the active snapshot: ${operation.indexedAt} < ${new Date(latestIndexedAt).toISOString()}`
    );
  }
  await replacePostgresActiveObjectIndex(client, tenant, operation.namespace, snapshotId);

  await client.query(
    `update platform_object_index_snapshots
     set is_latest = false
     where organization_id = $1 and space_id = $2 and namespace = $3 and is_latest = true`,
    [tenant.organizationId, tenant.spaceId, operation.namespace]
  );
  await client.query(
    `insert into platform_object_index_snapshots
      (organization_id, space_id, namespace, snapshot_id, is_latest, indexed_at, total_objects, total_links, payload, sealed_at)
     values ($1, $2, $3, $4, true, $5::timestamptz, $6, $7, $8::jsonb, $5::timestamptz)
     on conflict (organization_id, space_id, namespace, snapshot_id)
     do update set is_latest = true,
                   indexed_at = excluded.indexed_at,
                   total_objects = excluded.total_objects,
                   total_links = excluded.total_links,
                   payload = excluded.payload,
                   sealed_at = excluded.sealed_at
     where platform_object_index_snapshots.sealed_at is null`,
    [
      tenant.organizationId,
      tenant.spaceId,
      operation.namespace,
      snapshotId,
      operation.snapshot.indexedAt,
      operation.snapshot.totalObjects,
      operation.snapshot.totalLinks,
      serializedPostgresJsonbValue(operation.snapshot, { valueLabel: "Object Index snapshot" }).json
    ]
  );
  await activatePostgresObjectIndexOntologyBinding(
    client,
    tenant,
    operation.namespace,
    snapshotId,
    operation.snapshot.ontologyVersionId,
    operation.snapshot.contentSignature,
    operation.indexedAt
  );
  await client.query("select platform_analyze_object_index_cold_bootstrap()");
  await invalidatePostgresTransientObjectSets(client, tenant, operation.namespace);
}

export async function replacePostgresProjectObjectIndex(
  client: pg.PoolClient,
  operation: PlatformObjectIndexReplaceProjectOperation
): Promise<void> {
  const tenant = await setPostgresTenantContext(client, {
    ...operation,
    security: TRUSTED_OBJECT_INDEX_MAINTENANCE_SECURITY
  });
  await client.query(
    `select pg_advisory_xact_lock(hashtext($1), hashtext($2 || ':' || $3 || ':object-index'))`,
    [tenant.organizationId, tenant.spaceId, operation.namespace]
  );
  const latestResult = await client.query(
    `select snapshot_id, delta_depth
     from platform_object_index_snapshots
     where organization_id = $1 and space_id = $2 and namespace = $3 and is_latest = true
     limit 1`,
    [tenant.organizationId, tenant.spaceId, operation.namespace]
  );
  const latestSnapshotId = latestResult.rows[0]?.snapshot_id
    ? String(latestResult.rows[0].snapshot_id)
    : null;
  const deltaDepth = Number(latestResult.rows[0]?.delta_depth ?? -1) + 1;
  if (latestSnapshotId === operation.snapshot.snapshotId) return;
  if (latestSnapshotId !== operation.expectedLatestSnapshotId) {
    throw new Error(
      `object index project replacement base changed: expected ${operation.expectedLatestSnapshotId ?? "none"}, got ${latestSnapshotId ?? "none"}`
    );
  }

  const encodedProjectId = encodeURIComponent(operation.projectId);
  const projectDataSourcePrefix = `dataset:${encodedProjectId}:`;
  if (operation.objects.some((record) => !record.source?.dataSourceId?.startsWith(projectDataSourcePrefix))) {
    throw new Error("object index project replacement object escaped the approved project scope");
  }
  if (operation.providers.some((provider) => !provider.dataSourceId.startsWith(projectDataSourcePrefix))) {
    throw new Error("object index project replacement provider escaped the approved project scope");
  }

  const snapshotId = operation.snapshot.snapshotId;
  await client.query(
    `insert into platform_object_index_snapshots
      (organization_id, space_id, namespace, snapshot_id, is_latest, indexed_at, total_objects, total_links,
       parent_snapshot_id, replacement_data_source_prefix, delta_depth, payload)
     values ($1, $2, $3, $4, false, $5::timestamptz, 0, 0, $6, $7, $8, $9::jsonb)`,
    [
      tenant.organizationId, tenant.spaceId, operation.namespace, snapshotId, operation.indexedAt,
      latestSnapshotId, projectDataSourcePrefix, deltaDepth,
      serializedPostgresJsonbValue({
        ...operation.snapshot,
        ...(latestSnapshotId ? { parentSnapshotId: latestSnapshotId } : {}),
        replacementDataSourcePrefix: projectDataSourcePrefix,
        deltaDepth
      }, { valueLabel: "project Object Index snapshot" }).json
    ]
  );

  await upsertPostgresObjectIndexProviders(
    client, tenant, operation.namespace, snapshotId, operation.providers, operation.indexedAt
  );
  await upsertPostgresObjectIndexObjects(
    client, tenant, operation.namespace, snapshotId, operation.objects, operation.indexedAt
  );
  await upsertPostgresObjectSpatialPoints(client, tenant, operation.namespace, snapshotId, operation.objects);
  await upsertPostgresObjectSpatialShapes(client, tenant, operation.namespace, snapshotId, operation.objects);
  await upsertPostgresObjectSpatialTracks(client, tenant, operation.namespace, snapshotId, operation.objects);
  await upsertPostgresObjectIndexLinks(client, tenant, operation.namespace, snapshotId, operation.links);
  await assertPostgresProjectObjectLinksInScope(client, tenant, operation.namespace, snapshotId);
  await replacePostgresActiveProjectObjectIndex(
    client, tenant, operation.namespace, snapshotId, projectDataSourcePrefix
  );

  const counts = await client.query(
    `select
       (select count(*)::integer from platform_active_indexed_objects where organization_id = $1 and space_id = $2 and namespace = $3) as total_objects,
       (select count(*)::integer from platform_active_object_links where organization_id = $1 and space_id = $2 and namespace = $3) as total_links,
       coalesce((select jsonb_object_agg(object_type_id, count_value) from (
         select object_type_id, count(*)::integer as count_value
         from platform_active_indexed_objects where organization_id = $1 and space_id = $2 and namespace = $3
         group by object_type_id
       ) grouped), '{}'::jsonb) as object_types`,
    [tenant.organizationId, tenant.spaceId, operation.namespace]
  );
  const snapshot = {
    ...operation.snapshot,
    ...(latestSnapshotId ? { parentSnapshotId: latestSnapshotId } : {}),
    replacementDataSourcePrefix: projectDataSourcePrefix,
    deltaDepth,
    totalObjects: Number(counts.rows[0]?.total_objects ?? 0),
    totalLinks: Number(counts.rows[0]?.total_links ?? 0),
    objectTypes: counts.rows[0]?.object_types ?? {}
  };
  await client.query(
    `update platform_object_index_snapshots
     set indexed_at = $5::timestamptz, total_objects = $6, total_links = $7, payload = $8::jsonb
     where organization_id = $1 and space_id = $2 and namespace = $3 and snapshot_id = $4`,
    [
      tenant.organizationId,
      tenant.spaceId,
      operation.namespace,
      snapshotId,
      operation.indexedAt,
      snapshot.totalObjects,
      snapshot.totalLinks,
      serializedPostgresJsonbValue(snapshot, { valueLabel: "project Object Index snapshot" }).json
    ]
  );
  await client.query(
    `update platform_object_index_snapshots
     set is_latest = false
     where organization_id = $1 and space_id = $2 and namespace = $3 and is_latest = true`,
    [tenant.organizationId, tenant.spaceId, operation.namespace]
  );
  await client.query(
    `update platform_object_index_snapshots
     set is_latest = true, sealed_at = $5::timestamptz
     where organization_id = $1 and space_id = $2 and namespace = $3 and snapshot_id = $4`,
    [tenant.organizationId, tenant.spaceId, operation.namespace, snapshotId, operation.indexedAt]
  );
  await activatePostgresObjectIndexOntologyBinding(
    client,
    tenant,
    operation.namespace,
    snapshotId,
    snapshot.ontologyVersionId,
    snapshot.contentSignature,
    operation.indexedAt
  );
  await invalidatePostgresTransientObjectSets(client, tenant, operation.namespace);
}

async function invalidatePostgresTransientObjectSets(
  client: pg.PoolClient,
  tenant: Tenant,
  namespace: string
): Promise<void> {
  // Materialized ObjectSets are snapshot-derived query caches. Once latest
  // moves, keeping their old membership silently mixes two immutable Object
  // Index snapshots. Saved ObjectSets have an independent governed membership
  // contract and are intentionally left untouched.
  await client.query(
    `delete from platform_object_set_members
     where organization_id = $1 and space_id = $2 and namespace = $3
       and collection_kind = 'object_set'`,
    [tenant.organizationId, tenant.spaceId, namespace]
  );
  await client.query(
    `delete from platform_object_sets
     where organization_id = $1 and space_id = $2 and namespace = $3`,
    [tenant.organizationId, tenant.spaceId, namespace]
  );
}

async function upsertPostgresObjectIndexProviders(
  client: pg.PoolClient,
  tenant: Tenant,
  namespace: string,
  snapshotId: string,
  providers: PlatformObjectIndexReplaceOperation["providers"],
  indexedAt: string
): Promise<void> {
  for (const batch of serializedPostgresJsonbBatches(lastByConflictKey(providers, (provider) => provider.id), (provider) => ({
    provider_id: provider.id,
    object_type_id: provider.objectTypeId,
    data_source_id: provider.dataSourceId,
    mode: provider.mode,
    payload: provider,
    updated_at: indexedAt
  }), { maxRows: 5000 })) {
    await client.query(
      `insert into platform_object_providers
        (organization_id, space_id, namespace, snapshot_id, provider_id, object_type_id, data_source_id, mode, payload, updated_at)
       select $1, $2, $3, $4, rows.provider_id, rows.object_type_id, rows.data_source_id, rows.mode, rows.payload, rows.updated_at::timestamptz
       from jsonb_to_recordset($5::jsonb) as rows(
         provider_id text, object_type_id text, data_source_id text, mode text, payload jsonb, updated_at text
       )
       on conflict (organization_id, space_id, namespace, snapshot_id, provider_id)
       do update set object_type_id = excluded.object_type_id,
                     data_source_id = excluded.data_source_id,
                     mode = excluded.mode,
                     payload = excluded.payload,
                     updated_at = excluded.updated_at`,
      [tenant.organizationId, tenant.spaceId, namespace, snapshotId, batch.json]
    );
  }
}

async function upsertPostgresObjectIndexObjects(
  client: pg.PoolClient,
  tenant: Tenant,
  namespace: string,
  snapshotId: string,
  objects: PlatformObjectIndexReplaceOperation["objects"],
  indexedAt: string
): Promise<void> {
  const copyEnabled = !["0", "false", "off", "no"].includes(
    (envValue("PLATFORM_POSTGRES_OBJECT_INDEX_COPY") ?? "1").trim().toLowerCase()
  );
  if (await copyPostgresObjectIndexObjects(
    client,
    tenant,
    namespace,
    snapshotId,
    objects,
    indexedAt,
    {
      searchText: platformObjectIndexSearchText,
      propertyText: platformObjectIndexPropertyText
    },
    { enabled: copyEnabled }
  )) return;
  for (const batch of serializedPostgresJsonbBatches(
    lastByConflictKey(objects, (record) => `${record.objectTypeId}:${record.objectId}`),
    (record) => ({
      object_key: `${record.objectTypeId}:${record.objectId}`,
      object_type_id: record.objectTypeId,
      object_id: record.objectId,
      display_name: record.displayName ?? null,
      data_source_id: record.source?.dataSourceId ?? null,
      provider_id: record.source?.providerId ?? null,
      search_text: platformObjectIndexSearchText(record),
      property_text: platformObjectIndexPropertyText(record),
      updated_at: record.updatedAt ?? indexedAt,
      payload: record
    }),
    { maxRows: 5000 }
  )) {
    await client.query(
      `insert into platform_indexed_objects
        (organization_id, space_id, namespace, snapshot_id, object_key, object_type_id, object_id, display_name, data_source_id, provider_id, search_text, property_text, updated_at, payload)
       select $1, $2, $3, $4, rows.object_key, rows.object_type_id, rows.object_id, rows.display_name, rows.data_source_id,
              rows.provider_id, rows.search_text, rows.property_text, rows.updated_at::timestamptz, rows.payload
       from jsonb_to_recordset($5::jsonb) as rows(
         object_key text, object_type_id text, object_id text, display_name text, data_source_id text,
         provider_id text, search_text text, property_text jsonb, updated_at text, payload jsonb
       )
       on conflict (organization_id, space_id, namespace, snapshot_id, object_key)
       do update set object_type_id = excluded.object_type_id,
                     object_id = excluded.object_id,
                     display_name = excluded.display_name,
                     data_source_id = excluded.data_source_id,
                     provider_id = excluded.provider_id,
                     search_text = excluded.search_text,
                     property_text = excluded.property_text,
                     updated_at = excluded.updated_at,
                     payload = excluded.payload`,
      [tenant.organizationId, tenant.spaceId, namespace, snapshotId, batch.json]
    );
  }
}

async function upsertPostgresObjectIndexLinks(
  client: pg.PoolClient,
  tenant: Tenant,
  namespace: string,
  snapshotId: string,
  links: PlatformObjectIndexReplaceOperation["links"]
): Promise<void> {
  for (const batch of serializedPostgresJsonbBatches(lastByConflictKey(links, objectLinkConflictKey), (link) => ({
    link_key: objectLinkConflictKey(link),
    source_object_type_id: link.sourceObjectTypeId,
    source_object_id: link.sourceObjectId,
    link_type_id: link.linkTypeId,
    target_object_id: link.targetObjectId,
    target_object_type_id: link.targetObjectTypeId ?? null,
    updated_at: link.updatedAt,
    payload: link
  }), { maxRows: 5000 })) {
    await client.query(
      `insert into platform_object_links
        (organization_id, space_id, namespace, snapshot_id, link_key, source_object_type_id, source_object_id, link_type_id,
         target_object_id, target_object_type_id, updated_at, payload)
       select $1, $2, $3, $4, rows.link_key, rows.source_object_type_id, rows.source_object_id, rows.link_type_id,
              rows.target_object_id, rows.target_object_type_id, rows.updated_at::timestamptz, rows.payload
       from jsonb_to_recordset($5::jsonb) as rows(
         link_key text, source_object_type_id text, source_object_id text, link_type_id text,
         target_object_id text, target_object_type_id text, updated_at text, payload jsonb
       )
       on conflict (organization_id, space_id, namespace, snapshot_id, link_key)
       do update set source_object_type_id = excluded.source_object_type_id,
                     source_object_id = excluded.source_object_id,
                     link_type_id = excluded.link_type_id,
                     target_object_id = excluded.target_object_id,
                     target_object_type_id = excluded.target_object_type_id,
                     updated_at = excluded.updated_at,
                     payload = excluded.payload`,
      [tenant.organizationId, tenant.spaceId, namespace, snapshotId, batch.json]
    );
  }
}

async function assertPostgresProjectObjectLinksInScope(
  client: pg.PoolClient,
  tenant: Tenant,
  namespace: string,
  snapshotId: string
): Promise<void> {
  const escaped = await client.query(
    `select links.source_object_type_id, links.source_object_id
     from platform_object_links links
     left join platform_indexed_objects objects
       on objects.organization_id = links.organization_id
      and objects.space_id = links.space_id
      and objects.namespace = links.namespace
      and objects.snapshot_id = links.snapshot_id
      and objects.object_key = links.source_object_type_id || ':' || links.source_object_id
     where links.organization_id = $1 and links.space_id = $2
       and links.namespace = $3 and links.snapshot_id = $4
       and objects.object_key is null
     limit 1`,
    [tenant.organizationId, tenant.spaceId, namespace, snapshotId]
  );
  if (escaped.rows.length > 0) {
    throw new Error("object index project replacement link escaped the approved project scope");
  }
}

export async function appendPostgresHistoricalProjectObjectIndex(
  client: pg.PoolClient,
  operation: PlatformObjectIndexAppendHistoricalProjectOperation
): Promise<void> {
  const tenant = await setPostgresTenantContext(client, {
    ...operation,
    security: TRUSTED_OBJECT_INDEX_MAINTENANCE_SECURITY
  });
  await client.query(
    `select pg_advisory_xact_lock(hashtext($1), hashtext($2 || ':' || $3 || ':object-index'))`,
    [tenant.organizationId, tenant.spaceId, operation.namespace]
  );
  const anchors = await client.query(
    `select snapshot_id, indexed_at, is_latest
     from platform_object_index_snapshots
     where organization_id = $1 and space_id = $2 and namespace = $3
       and (snapshot_id = $4 or snapshot_id = $5 or is_latest = true)`,
    [tenant.organizationId, tenant.spaceId, operation.namespace, operation.baseSnapshotId, operation.snapshot.snapshotId]
  );
  const existing = anchors.rows.find((row) => String(row.snapshot_id) === operation.snapshot.snapshotId);
  if (existing) return;
  const latest = anchors.rows.find((row) => Boolean(row.is_latest));
  const base = anchors.rows.find((row) => String(row.snapshot_id) === operation.baseSnapshotId);
  if (!latest || String(latest.snapshot_id) !== operation.expectedLatestSnapshotId) {
    throw new Error(`object index historical append latest anchor changed: expected ${operation.expectedLatestSnapshotId}, got ${latest?.snapshot_id ?? "none"}`);
  }
  if (!base) throw new Error(`object index historical append base ${operation.baseSnapshotId} is not retained`);
  const baseAt = new Date(base.indexed_at).getTime();
  const replayAt = new Date(operation.indexedAt).getTime();
  const latestAt = new Date(latest.indexed_at).getTime();
  if (!Number.isFinite(replayAt) || baseAt > replayAt || replayAt >= latestAt) {
    throw new Error("object index historical append timestamp must be between its retained base and current latest snapshot");
  }
  const encodedProjectPrefix = `dataset:${encodeURIComponent(operation.projectId)}:`;
  if (operation.objects.some((record) => !record.source?.dataSourceId?.startsWith(encodedProjectPrefix))) {
    throw new Error("object index historical append object escaped the approved project scope");
  }
  const snapshotId = operation.snapshot.snapshotId;
  await client.query(
    `insert into platform_object_index_snapshots
      (organization_id, space_id, namespace, snapshot_id, is_latest, indexed_at, total_objects, total_links, payload)
     values ($1, $2, $3, $4, false, $5::timestamptz, 0, 0, $6::jsonb)`,
    [tenant.organizationId, tenant.spaceId, operation.namespace, snapshotId, operation.indexedAt,
      serializedPostgresJsonbValue(operation.snapshot, { valueLabel: "historical Object Index snapshot" }).json]
  );
  await client.query(
    `insert into platform_object_providers
      (organization_id, space_id, namespace, snapshot_id, provider_id, object_type_id, data_source_id, mode, payload, updated_at)
     select organization_id, space_id, namespace, $5, provider_id, object_type_id, data_source_id, mode, payload, updated_at
     from platform_object_providers
     where organization_id = $1 and space_id = $2 and namespace = $3 and snapshot_id = $4`,
    [tenant.organizationId, tenant.spaceId, operation.namespace, operation.baseSnapshotId, snapshotId]
  );
  await client.query(
    `insert into platform_indexed_objects
      (organization_id, space_id, namespace, snapshot_id, object_key, object_type_id, object_id, display_name, data_source_id, provider_id, search_text, property_text, updated_at, payload)
     select organization_id, space_id, namespace, $5, object_key, object_type_id, object_id, display_name, data_source_id, provider_id, search_text, property_text, updated_at, payload
     from platform_indexed_objects
     where organization_id = $1 and space_id = $2 and namespace = $3 and snapshot_id = $4`,
    [tenant.organizationId, tenant.spaceId, operation.namespace, operation.baseSnapshotId, snapshotId]
  );
  await client.query(
    `insert into platform_indexed_object_spatial_points
      (organization_id, space_id, namespace, snapshot_id, object_key, object_type_id, object_id, binding_id,
       longitude_property_id, latitude_property_id, position)
     select organization_id, space_id, namespace, $5, object_key, object_type_id, object_id, binding_id,
            longitude_property_id, latitude_property_id, position
     from platform_indexed_object_spatial_points
     where organization_id = $1 and space_id = $2 and namespace = $3 and snapshot_id = $4`,
    [tenant.organizationId, tenant.spaceId, operation.namespace, operation.baseSnapshotId, snapshotId]
  );
  await client.query(
    `insert into platform_indexed_object_spatial_shapes
      (organization_id, space_id, namespace, snapshot_id, object_key, object_type_id, object_id, binding_id,
       property_id, geometry)
     select organization_id, space_id, namespace, $5, object_key, object_type_id, object_id, binding_id,
            property_id, geometry
     from platform_indexed_object_spatial_shapes
     where organization_id = $1 and space_id = $2 and namespace = $3 and snapshot_id = $4`,
    [tenant.organizationId, tenant.spaceId, operation.namespace, operation.baseSnapshotId, snapshotId]
  );
  await client.query(
    `insert into platform_indexed_object_spatial_tracks
      (organization_id, space_id, namespace, snapshot_id, object_key, object_type_id, object_id, binding_id,
       latitude_time_series_property_id, longitude_time_series_property_id, geometry, sample_count,
       start_timestamp, end_timestamp)
     select organization_id, space_id, namespace, $5, object_key, object_type_id, object_id, binding_id,
            latitude_time_series_property_id, longitude_time_series_property_id, geometry, sample_count,
            start_timestamp, end_timestamp
     from platform_indexed_object_spatial_tracks
     where organization_id = $1 and space_id = $2 and namespace = $3 and snapshot_id = $4`,
    [tenant.organizationId, tenant.spaceId, operation.namespace, operation.baseSnapshotId, snapshotId]
  );
  await client.query(
    `insert into platform_object_links
      (organization_id, space_id, namespace, snapshot_id, link_key, source_object_type_id, source_object_id, link_type_id, target_object_id, target_object_type_id, updated_at, payload)
     select organization_id, space_id, namespace, $5, link_key, source_object_type_id, source_object_id, link_type_id, target_object_id, target_object_type_id, updated_at, payload
     from platform_object_links
     where organization_id = $1 and space_id = $2 and namespace = $3 and snapshot_id = $4`,
    [tenant.organizationId, tenant.spaceId, operation.namespace, operation.baseSnapshotId, snapshotId]
  );
  const refs = lastByConflictKey(operation.replaceRefs, (ref) => `${ref.objectTypeId}:${ref.objectId}`);
  for (const batch of serializedPostgresJsonbBatches(refs, (ref) => ({
    object_type_id: ref.objectTypeId,
    object_id: ref.objectId
  }))) {
    await client.query(
      `delete from platform_indexed_objects target
       using jsonb_to_recordset($5::jsonb) as refs(object_type_id text, object_id text)
       where target.organization_id = $1 and target.space_id = $2 and target.namespace = $3 and target.snapshot_id = $4
         and target.object_type_id = refs.object_type_id and target.object_id = refs.object_id`,
      [tenant.organizationId, tenant.spaceId, operation.namespace, snapshotId, batch.json]
    );
    await client.query(
      `delete from platform_object_links target
       using jsonb_to_recordset($5::jsonb) as refs(object_type_id text, object_id text)
       where target.organization_id = $1 and target.space_id = $2 and target.namespace = $3 and target.snapshot_id = $4
         and target.source_object_type_id = refs.object_type_id and target.source_object_id = refs.object_id`,
      [tenant.organizationId, tenant.spaceId, operation.namespace, snapshotId, batch.json]
    );
  }
  await upsertHistoricalProviders(client, tenant, operation, snapshotId);
  await upsertHistoricalObjects(client, tenant, operation, snapshotId);
  await upsertPostgresObjectSpatialPoints(client, tenant, operation.namespace, snapshotId, operation.objects);
  await upsertPostgresObjectSpatialShapes(client, tenant, operation.namespace, snapshotId, operation.objects);
  await upsertPostgresObjectSpatialTracks(client, tenant, operation.namespace, snapshotId, operation.objects);
  await upsertHistoricalLinks(client, tenant, operation, snapshotId);
  const counts = await client.query(
    `select
       (select count(*)::integer from platform_indexed_objects where organization_id = $1 and space_id = $2 and namespace = $3 and snapshot_id = $4) as total_objects,
       (select count(*)::integer from platform_object_links where organization_id = $1 and space_id = $2 and namespace = $3 and snapshot_id = $4) as total_links,
       coalesce((select jsonb_object_agg(object_type_id, count_value) from (
         select object_type_id, count(*)::integer as count_value
         from platform_indexed_objects where organization_id = $1 and space_id = $2 and namespace = $3 and snapshot_id = $4
         group by object_type_id
       ) grouped), '{}'::jsonb) as object_types`,
    [tenant.organizationId, tenant.spaceId, operation.namespace, snapshotId]
  );
  const snapshot = {
    ...operation.snapshot,
    totalObjects: Number(counts.rows[0]?.total_objects ?? 0),
    totalLinks: Number(counts.rows[0]?.total_links ?? 0),
    objectTypes: counts.rows[0]?.object_types ?? {}
  };
  await client.query(
    `update platform_object_index_snapshots
     set total_objects = $5, total_links = $6, payload = $7::jsonb, sealed_at = $8::timestamptz
     where organization_id = $1 and space_id = $2 and namespace = $3 and snapshot_id = $4 and is_latest = false`,
    [tenant.organizationId, tenant.spaceId, operation.namespace, snapshotId, snapshot.totalObjects, snapshot.totalLinks,
      serializedPostgresJsonbValue(snapshot, { valueLabel: "historical Object Index snapshot" }).json,
      operation.indexedAt]
  );
}

async function upsertHistoricalProviders(
  client: pg.PoolClient,
  tenant: Tenant,
  operation: PlatformObjectIndexAppendHistoricalProjectOperation,
  snapshotId: string
): Promise<void> {
  for (const batch of serializedPostgresJsonbBatches(lastByConflictKey(operation.providers, (provider) => provider.id), (provider) => ({
    provider_id: provider.id, object_type_id: provider.objectTypeId, data_source_id: provider.dataSourceId,
    mode: provider.mode, payload: provider, updated_at: operation.indexedAt
  }), { maxRows: 5000 })) {
    await client.query(
      `insert into platform_object_providers
        (organization_id, space_id, namespace, snapshot_id, provider_id, object_type_id, data_source_id, mode, payload, updated_at)
       select $1, $2, $3, $4, rows.provider_id, rows.object_type_id, rows.data_source_id, rows.mode, rows.payload, rows.updated_at::timestamptz
       from jsonb_to_recordset($5::jsonb) as rows(provider_id text, object_type_id text, data_source_id text, mode text, payload jsonb, updated_at text)
       on conflict (organization_id, space_id, namespace, snapshot_id, provider_id)
       do update set object_type_id = excluded.object_type_id, data_source_id = excluded.data_source_id,
                     mode = excluded.mode, payload = excluded.payload, updated_at = excluded.updated_at`,
      [tenant.organizationId, tenant.spaceId, operation.namespace, snapshotId, batch.json]
    );
  }
}

async function upsertHistoricalObjects(
  client: pg.PoolClient,
  tenant: Tenant,
  operation: PlatformObjectIndexAppendHistoricalProjectOperation,
  snapshotId: string
): Promise<void> {
  for (const batch of serializedPostgresJsonbBatches(lastByConflictKey(operation.objects, (record) => `${record.objectTypeId}:${record.objectId}`), (record) => ({
    object_key: `${record.objectTypeId}:${record.objectId}`, object_type_id: record.objectTypeId, object_id: record.objectId,
    display_name: record.displayName ?? null, data_source_id: record.source?.dataSourceId ?? null,
    provider_id: record.source?.providerId ?? null, search_text: platformObjectIndexSearchText(record),
    property_text: platformObjectIndexPropertyText(record), updated_at: record.updatedAt ?? operation.indexedAt, payload: record
  }), { maxRows: 5000 })) {
    await client.query(
      `insert into platform_indexed_objects
        (organization_id, space_id, namespace, snapshot_id, object_key, object_type_id, object_id, display_name, data_source_id, provider_id, search_text, property_text, updated_at, payload)
       select $1, $2, $3, $4, rows.object_key, rows.object_type_id, rows.object_id, rows.display_name, rows.data_source_id,
              rows.provider_id, rows.search_text, rows.property_text, rows.updated_at::timestamptz, rows.payload
       from jsonb_to_recordset($5::jsonb) as rows(object_key text, object_type_id text, object_id text, display_name text,
         data_source_id text, provider_id text, search_text text, property_text jsonb, updated_at text, payload jsonb)
       on conflict (organization_id, space_id, namespace, snapshot_id, object_key)
       do update set object_type_id = excluded.object_type_id, object_id = excluded.object_id, display_name = excluded.display_name,
                     data_source_id = excluded.data_source_id, provider_id = excluded.provider_id, search_text = excluded.search_text,
                     property_text = excluded.property_text, updated_at = excluded.updated_at, payload = excluded.payload`,
      [tenant.organizationId, tenant.spaceId, operation.namespace, snapshotId, batch.json]
    );
  }
}

async function upsertHistoricalLinks(
  client: pg.PoolClient,
  tenant: Tenant,
  operation: PlatformObjectIndexAppendHistoricalProjectOperation,
  snapshotId: string
): Promise<void> {
  for (const batch of serializedPostgresJsonbBatches(lastByConflictKey(operation.links, objectLinkConflictKey), (link) => ({
    link_key: objectLinkConflictKey(link), source_object_type_id: link.sourceObjectTypeId,
    source_object_id: link.sourceObjectId, link_type_id: link.linkTypeId, target_object_id: link.targetObjectId,
    target_object_type_id: link.targetObjectTypeId ?? null, updated_at: link.updatedAt, payload: link
  }), { maxRows: 5000 })) {
    await client.query(
      `insert into platform_object_links
        (organization_id, space_id, namespace, snapshot_id, link_key, source_object_type_id, source_object_id, link_type_id,
         target_object_id, target_object_type_id, updated_at, payload)
       select $1, $2, $3, $4, rows.link_key, rows.source_object_type_id, rows.source_object_id, rows.link_type_id,
              rows.target_object_id, rows.target_object_type_id, rows.updated_at::timestamptz, rows.payload
       from jsonb_to_recordset($5::jsonb) as rows(link_key text, source_object_type_id text, source_object_id text,
         link_type_id text, target_object_id text, target_object_type_id text, updated_at text, payload jsonb)
       on conflict (organization_id, space_id, namespace, snapshot_id, link_key)
       do update set source_object_type_id = excluded.source_object_type_id, source_object_id = excluded.source_object_id,
                     link_type_id = excluded.link_type_id, target_object_id = excluded.target_object_id,
                     target_object_type_id = excluded.target_object_type_id, updated_at = excluded.updated_at, payload = excluded.payload`,
      [tenant.organizationId, tenant.spaceId, operation.namespace, snapshotId, batch.json]
    );
  }
}

function objectLinkConflictKey(link: PlatformObjectIndexReplaceOperation["links"][number]): string {
  return `${link.sourceObjectTypeId}:${link.sourceObjectId}:${link.linkTypeId}:${link.targetObjectId}:${link.targetObjectTypeId ?? ""}`;
}

function lastByConflictKey<T>(values: T[], keyFor: (value: T) => string): T[] {
  const uniqueValues = new Map<string, T>();
  for (const value of values) uniqueValues.set(keyFor(value), value);
  return Array.from(uniqueValues.values());
}

export function jsonbChunks<T>(
  values: T[],
  maxItems = 5000,
  maxEncodedBytes = 8 * 1024 * 1024
): T[][] {
  return [...serializedPostgresJsonbBatches(values, (value) => value, {
    maxRows: maxItems,
    maxBytes: maxEncodedBytes,
    rowLabel: jsonbRowIdentity
  })].map((batch) => batch.rows);
}

function jsonbRowIdentity(value: unknown): string {
  if (!value || typeof value !== "object" || Array.isArray(value)) return "<unknown>";
  const row = value as Record<string, unknown>;
  const identity = row.object_key ?? row.provider_id ?? row.link_key ?? row.object_id;
  return typeof identity === "string" && identity.trim() ? identity : "<unknown>";
}
