import type pg from "pg";
import { PLATFORM_SAVED_OBJECT_SET_MAX_LINK_DEPTH, type PlatformSavedObjectSetRecord } from "#shared/objects";
import type { PlatformSavedObjectSetUpsertOperation } from "../../../../platform/objects/index/platform_object_index_persistence.js";
import { assertSavedObjectSetDerivationChain } from "../../../../platform/objects/sets/platform_object_set_derivation_chain.js";
import type { ResolvedPlatformTenantScope } from "../../../../platform/tenancy/platform_tenant_scope.js";
import { PlatformPersistenceConflictError } from "../../platform_persistence_helpers.js";
import { serializedPostgresJsonbBatches } from "../platform_persistence_postgres_jsonb_batches.js";

type SourceQuery = (sql: string, values: unknown[]) => Promise<pg.QueryResult<{ payload: PlatformSavedObjectSetRecord }>>;

export async function readPostgresSavedObjectSetSourceChain(
  query: SourceQuery,
  tenant: ResolvedPlatformTenantScope,
  namespace: string,
  sourceId: string,
  lock = false
): Promise<PlatformSavedObjectSetRecord[]> {
  const result = await query(
    `with recursive chain as (
       select head.object_set_id, head.payload, array[head.object_set_id] as visited, 1 as depth
       from platform_saved_object_sets head
       where head.organization_id = $1 and head.space_id = $2 and head.namespace = $3 and head.object_set_id = $4
       union all
       select parent.object_set_id, parent.payload, chain.visited || parent.object_set_id, chain.depth + 1
       from chain
       join platform_saved_object_sets parent
         on parent.organization_id = $1 and parent.space_id = $2 and parent.namespace = $3
        and parent.object_set_id = chain.payload->'derivation'->>'sourceObjectSetId'
       where chain.depth < $5 and not parent.object_set_id = any(chain.visited)
     ) select chain.payload from chain ${lock ? `join platform_saved_object_sets current_record
       on current_record.organization_id = $1 and current_record.space_id = $2 and current_record.namespace = $3
      and current_record.object_set_id = chain.object_set_id and current_record.payload = chain.payload` : ""}
     order by chain.depth${lock ? " for share of current_record" : ""}`,
    [tenant.organizationId, tenant.spaceId, namespace, sourceId, PLATFORM_SAVED_OBJECT_SET_MAX_LINK_DEPTH + 1]
  );
  return result.rows.map(row => row.payload);
}

export async function lockPostgresSavedObjectSetSources(
  client: pg.PoolClient,
  tenant: ResolvedPlatformTenantScope,
  operations: PlatformSavedObjectSetUpsertOperation[]
): Promise<void> {
  const latest = new Map(operations.map(operation => [`${operation.namespace}\0${operation.objectSet.objectSetId}`, operation]));
  for (const { namespace, objectSet } of latest.values()) {
    if (!objectSet.derivation) continue;
    // Hold every ancestor while the saved definition and its dependencies commit.
    const sources = await readPostgresSavedObjectSetSourceChain(
      (sql, values) => client.query(sql, values), tenant, namespace, objectSet.derivation.sourceObjectSetId, true
    ).catch(error => {
      if (error?.code === "40P01") {
        throw new PlatformPersistenceConflictError("An ObjectSet dependency changed concurrently. Refresh before saving.");
      }
      throw error;
    });
    assertSavedObjectSetDerivationChain(objectSet, sources);
    const disallowedDepth = PLATFORM_SAVED_OBJECT_SET_MAX_LINK_DEPTH + 1 - sources.length;
    const descendants = await client.query<{ exceeds_limit: boolean }>(
      `with recursive descendants(object_set_id, depth) as (
         values ($4::text, 0)
         union all
         select child.object_set_id, descendants.depth + 1
         from descendants
         join platform_saved_object_sets child
           on child.organization_id = $1 and child.space_id = $2 and child.namespace = $3
          and child.payload->'derivation'->>'sourceObjectSetId' = descendants.object_set_id
         where descendants.depth < $5
       ) select exists(select 1 from descendants where depth = $5) as exceeds_limit`,
      [tenant.organizationId, tenant.spaceId, namespace, objectSet.objectSetId, disallowedDepth]
    );
    if (descendants.rows[0]?.exceeds_limit) {
      throw new PlatformPersistenceConflictError(`The change would extend a dependent ObjectSet beyond ${PLATFORM_SAVED_OBJECT_SET_MAX_LINK_DEPTH} links.`);
    }
  }
}

export async function lockExpectedPostgresSavedObjectSetSources(
  client: pg.PoolClient,
  tenant: ResolvedPlatformTenantScope,
  namespace: string,
  sources: readonly PlatformSavedObjectSetRecord[]
): Promise<void> {
  for (const batch of serializedPostgresJsonbBatches(sources, payload => ({ object_set_id: payload.objectSetId, payload }))) {
    const locked = await client.query(
      `select source.object_set_id
       from jsonb_to_recordset($4::jsonb) as expected(object_set_id text, payload jsonb)
       join platform_saved_object_sets source
         on source.organization_id = $1 and source.space_id = $2 and source.namespace = $3
        and source.object_set_id = expected.object_set_id and source.payload = expected.payload
       order by source.object_set_id for share of source`,
      [tenant.organizationId, tenant.spaceId, namespace, batch.json]
    );
    if (locked.rowCount !== batch.rowCount) {
      throw new PlatformPersistenceConflictError("A source ObjectSet changed. Refresh before deleting.");
    }
  }
}
