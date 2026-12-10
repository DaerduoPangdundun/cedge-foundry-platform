import type pg from "pg";
import {
  objectIndexDeltaSquashDepth,
  objectIndexDeltaSquashWithinMutationBudget,
  objectIndexSnapshotHasNoChildrenSql,
  selectLatestObjectIndexSnapshot
} from "./platform_persistence_postgres_object_index_compaction_support.js";

type Tenant = { organizationId: string; spaceId: string };

const referenceFamilies = [
  {
    active: "platform_active_indexed_objects", references: "platform_object_index_snapshot_object_refs",
    key: "object_key", metric: "referenceRowsWritten"
  },
  {
    active: "platform_active_object_providers", references: "platform_object_index_snapshot_provider_refs",
    key: "provider_id", metric: "providerReferenceRowsWritten"
  },
  {
    active: "platform_active_object_links", references: "platform_object_index_snapshot_link_refs",
    key: "link_key", metric: "linkReferenceRowsWritten"
  }
] as const;

type CheckpointBuild = {
  snapshot_id: string;
  publication_version: string;
  family: number;
  after_key: string | null;
  upper_keys: Array<string | null>;
};

/** Run under the namespace publication lock. Each call commits at most one checkpoint batch. */
export async function advanceObjectIndexCheckpoint(
  client: pg.PoolClient,
  tenant: Tenant,
  namespace: string,
  mutationRowLimit: number
) {
  const latest = await selectLatestObjectIndexSnapshot(client, tenant, namespace);
  const result = {
    latestSnapshotId: latest.snapshotId,
    referenceRowsWritten: 0,
    providerReferenceRowsWritten: 0,
    linkReferenceRowsWritten: 0,
    checkpointPending: false
  };
  if (!latest.snapshotId) return result;

  const scope = [tenant.organizationId, tenant.spaceId, namespace];
  const pending = await client.query<CheckpointBuild>(
    `select snapshot_id, publication_version, family, after_key, upper_keys
     from platform_object_index_checkpoint_builds
     where organization_id = $1 and space_id = $2 and namespace = $3`,
    scope
  );
  let build = pending.rows[0];
  const squashDepth = objectIndexDeltaSquashDepth();
  if (!build && latest.deltaDepth < squashDepth) return result;

  if (!build && await objectIndexDeltaSquashWithinMutationBudget(client, tenant, namespace, latest.snapshotId, mutationRowLimit)) {
    const params = [...scope, latest.snapshotId];
    for (const { active, references, key, metric } of referenceFamilies) {
      await client.query(
        `delete from ${references}
         where organization_id = $1 and space_id = $2 and namespace = $3 and logical_snapshot_id = $4`,
        params
      );
      const written = await client.query(
        `insert into ${references} (organization_id, space_id, namespace, logical_snapshot_id, ${key}, physical_snapshot_id)
         select organization_id, space_id, namespace, $4, ${key}, snapshot_id
         from ${active} where organization_id = $1 and space_id = $2 and namespace = $3`,
        params
      );
      result[metric] = written.rowCount ?? 0;
    }
    await sealObjectIndexCheckpoint(client, params);
    return result;
  }

  if (!build) {
    const upperKeys = referenceFamilies.map(({ active, key }) =>
      `(select ${key} from ${active} where organization_id = $1 and space_id = $2 and namespace = $3
        order by ${key} desc limit 1)`
    );
    const started = await client.query<CheckpointBuild>(
      `insert into platform_object_index_checkpoint_builds
        (organization_id, space_id, namespace, snapshot_id, publication_version, upper_keys)
       select organization_id, space_id, namespace, snapshot_id, publication_version, array[${upperKeys.join(", ")}]
       from platform_object_index_snapshots
       where organization_id = $1 and space_id = $2 and namespace = $3 and snapshot_id = $4
       returning snapshot_id, publication_version, family, after_key, upper_keys`,
      [...scope, latest.snapshotId]
    );
    build = started.rows[0]!;
  }

  // Reserve room for build creation, the checkpoint and head updates, and build deletion.
  let remaining = mutationRowLimit - 4;
  let family = build.family;
  let afterKey = build.after_key;
  while (family <= referenceFamilies.length && remaining > 0) {
    const { active, references, key, metric } = referenceFamilies[family - 1]!;
    const upperKey = build.upper_keys[family - 1];
    const batch = await client.query<{ scanned: number; written: number; last_key: string | null }>(
      `with page as materialized (
         select ${key}, snapshot_id from ${active}
         where organization_id = $1 and space_id = $2 and namespace = $3
           and ($4::text is null or ${key} > $4) and ${key} <= $5
         order by ${key} limit $6
       ), written as (
         insert into ${references} (organization_id, space_id, namespace, logical_snapshot_id, ${key}, physical_snapshot_id)
         select $1, $2, $3, $7, page.${key}, page.snapshot_id
         from page join platform_object_index_snapshots physical
           on physical.organization_id = $1 and physical.space_id = $2 and physical.namespace = $3
          and physical.snapshot_id = page.snapshot_id
         where physical.publication_version <= $8
         on conflict (organization_id, space_id, namespace, logical_snapshot_id, ${key}) do nothing
         returning 1
       )
       select count(*)::int as scanned, max(${key}) as last_key, (select count(*)::int from written) as written
       from page`,
      [...scope, afterKey, upperKey, remaining, build.snapshot_id, build.publication_version]
    );
    const page = batch.rows[0]!;
    result[metric] = page.written;
    if (page.scanned < remaining || page.last_key === upperKey) {
      family += 1;
      afterKey = null;
    } else {
      afterKey = page.last_key;
    }
    remaining -= page.scanned;
  }

  if (family <= referenceFamilies.length) {
    await client.query(
      `update platform_object_index_checkpoint_builds set family = $4, after_key = $5
       where organization_id = $1 and space_id = $2 and namespace = $3`,
      [...scope, family, afterKey]
    );
    result.checkpointPending = true;
    return result;
  }

  await sealObjectIndexCheckpoint(client, [...scope, build.snapshot_id]);
  await client.query(
    `delete from platform_object_index_checkpoint_builds
     where organization_id = $1 and space_id = $2 and namespace = $3`,
    scope
  );
  if (build.snapshot_id === latest.snapshotId) return result;

  // A concurrent delta can still descend from the checkpoint. Correct the
  // published head's depth for subsequent writers while leaving its ID intact.
  const rebased = await client.query<{ delta_depth: number }>(
    `with recursive lineage as (
       select snapshot_id, parent_snapshot_id, 0 as distance
       from platform_object_index_snapshots
       where organization_id = $1 and space_id = $2 and namespace = $3 and snapshot_id = $4
       union all
       select parent.snapshot_id, parent.parent_snapshot_id, lineage.distance + 1
       from lineage join platform_object_index_snapshots parent
         on parent.organization_id = $1 and parent.space_id = $2 and parent.namespace = $3
        and parent.snapshot_id = lineage.parent_snapshot_id
       where lineage.snapshot_id <> $5
     ) cycle snapshot_id set repeated using visited
     update platform_object_index_snapshots head
     set delta_depth = lineage.distance, payload = head.payload || jsonb_build_object('deltaDepth', lineage.distance)
     from lineage
     where head.organization_id = $1 and head.space_id = $2 and head.namespace = $3 and head.snapshot_id = $4
       and lineage.snapshot_id = $5 and not lineage.repeated
     returning head.delta_depth`,
    [...scope, latest.snapshotId, build.snapshot_id]
  );
  result.checkpointPending = (rebased.rows[0]?.delta_depth ?? latest.deltaDepth) >= squashDepth;
  return result;
}

async function sealObjectIndexCheckpoint(client: pg.PoolClient, params: string[]): Promise<void> {
  await client.query(
    `update platform_object_index_snapshots
     set parent_snapshot_id = null, replacement_data_source_prefix = null, delta_depth = 0,
         payload = (payload - 'parentSnapshotId' - 'replacementDataSourcePrefix' - 'deltaDepth')
                   || jsonb_build_object(
                        'deltaDepth', 0,
                        'referenceCompactedAt', now(),
                        'objectReferenceCompacted', true,
                        'providerReferenceCompacted', true,
                        'linkReferenceCompacted', true
                      )
     where organization_id = $1 and space_id = $2 and namespace = $3 and snapshot_id = $4`,
    params
  );
}

export async function pruneRetiredObjectIndexCheckpointReferences(
  client: pg.PoolClient,
  tenant: Tenant,
  namespace: string,
  mutationRowLimit: number
): Promise<boolean> {
  const scope = [tenant.organizationId, tenant.spaceId, namespace];
  const pending = await client.query<{ snapshot_id: string }>(
    `select segments.snapshot_id from platform_object_index_snapshots segments
     where segments.organization_id = $1 and segments.space_id = $2 and segments.namespace = $3
       and segments.is_storage_segment and segments.payload->>'retiredReferencesPending' = 'true'
       and ${objectIndexSnapshotHasNoChildrenSql("segments.snapshot_id")}
     order by segments.indexed_at, segments.snapshot_id limit 1 for update skip locked`,
    scope
  );
  const segment = pending.rows[0];
  if (!segment) return false;

  const params = [...scope, segment.snapshot_id];
  let remaining = mutationRowLimit - 1;
  for (const { references, key } of referenceFamilies) {
    const deleted = await client.query(
      `with batch as (
         select ${key} from ${references}
         where organization_id = $1 and space_id = $2 and namespace = $3 and logical_snapshot_id = $4
         order by ${key} limit $5
       )
       delete from ${references} refs using batch
       where refs.organization_id = $1 and refs.space_id = $2 and refs.namespace = $3
         and refs.logical_snapshot_id = $4 and refs.${key} = batch.${key}`,
      [...params, remaining]
    );
    remaining -= deleted.rowCount ?? 0;
    if (remaining === 0) return true;
  }
  await client.query(
    `update platform_object_index_snapshots set payload = payload - 'retiredReferencesPending'
     where organization_id = $1 and space_id = $2 and namespace = $3 and snapshot_id = $4`,
    params
  );
  return true;
}
