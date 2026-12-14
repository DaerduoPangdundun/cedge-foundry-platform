import pg from "pg";
import type {
  PlatformObjectIndexObjectListOptions,
  PlatformObjectSetMembersReplaceFromQueryOperation,
  PlatformObjectSetPolicyUpsertOperation,
  PlatformObjectSetUpsertOperation,
  PlatformSavedObjectSetDeleteOperation,
  PlatformSavedObjectSetUpsertOperation
} from "../../../../platform/objects/index/platform_object_index_persistence.js";
import { platformObjectSetQueryMembershipVersion } from "../../../../platform/objects/sets/platform_object_set_membership_version.js";
import type { PlatformTenantScope } from "../../../../platform/tenancy/platform_tenant_scope.js";
import { platformTenantScope } from "../../../../platform/tenancy/platform_tenant_scope.js";
import { envValue } from "../../../runtime/runtime_env.js";
import { iso } from "../platform_persistence_postgres_model.js";
import { postgresObjectPropertyFilterPredicates } from "../platform_object_property_filter_sql.js";
import { postgresObjectFilterExpressionPredicate } from "../platform_object_filter_expression_sql.js";
import { postgresObjectSearchPredicate } from "../platform_object_search_sql.js";
import {
  mappedPostgresValues,
  serializedPostgresJsonbBatches,
  serializedPostgresJsonbValue
} from "../platform_persistence_postgres_jsonb_batches.js";
import { setPostgresTenantContext } from "../platform_persistence_postgres_tenant.js";
import { PlatformPersistenceConflictError } from "../../platform_persistence_helpers.js";
import { lockExpectedPostgresSavedObjectSetSources, lockPostgresSavedObjectSetSources } from "./platform_persistence_postgres_saved_object_set_graph.js";

type Tenant = { organizationId: string; spaceId: string };

export async function upsertPostgresObjectSet(
  client: pg.PoolClient,
  operation: PlatformObjectSetUpsertOperation
): Promise<void> {
  const tenant = await setPostgresTenantContext(client, operation);
  const record = operation.objectSet;
  await client.query(
    `insert into platform_object_sets
      (organization_id, space_id, namespace, object_set_id, object_type_id, query_text, total, generated_at, lineage_version, payload)
     values ($1, $2, $3, $4, $5, $6, $7, $8::timestamptz, $9, $10::jsonb)
     on conflict (organization_id, space_id, namespace, object_set_id)
     do update set object_type_id = excluded.object_type_id,
                   query_text = excluded.query_text,
                   total = excluded.total,
                   generated_at = excluded.generated_at,
                   lineage_version = excluded.lineage_version,
                   payload = excluded.payload`,
    [
      tenant.organizationId,
      tenant.spaceId,
      operation.namespace,
      record.objectSetId,
      record.objectTypeId ?? null,
      record.query ?? null,
      record.total,
      record.generatedAt,
      record.lineageVersion ?? null,
      serializedPostgresJsonbValue(record, { valueLabel: "ObjectSet" }).json
    ]
  );
  await replaceObjectSetMembers(client, tenant, operation.namespace, "object_set", record.objectSetId, record.objectTypeId, record.objectIds);
}

export async function upsertPostgresObjectSets(
  client: pg.PoolClient,
  operations: PlatformObjectSetUpsertOperation[]
): Promise<void> {
  if (!operations.length) return;
  for (const group of objectOperationTenantGroups(operations)) {
    await setPostgresTenantContext(client, group[0]);
    for (const batch of serializedPostgresJsonbBatches(group, (operation) => {
      const tenant = platformTenantScope(operation);
      const record = operation.objectSet;
      return {
        organization_id: tenant.organizationId,
        space_id: tenant.spaceId,
        namespace: operation.namespace,
        object_set_id: record.objectSetId,
        object_type_id: record.objectTypeId ?? null,
        query_text: record.query ?? null,
        total: record.total,
        generated_at: record.generatedAt,
        lineage_version: record.lineageVersion ?? null,
        payload: record
      };
    }, { rowLabel: (row) => row.object_set_id })) {
      await client.query(
        `insert into platform_object_sets
        (organization_id, space_id, namespace, object_set_id, object_type_id, query_text, total, generated_at, lineage_version, payload)
       select rows.organization_id, rows.space_id, rows.namespace, rows.object_set_id, rows.object_type_id,
              rows.query_text, rows.total, rows.generated_at::timestamptz, rows.lineage_version, rows.payload
       from jsonb_to_recordset($1::jsonb) as rows(
         organization_id text,
         space_id text,
         namespace text,
         object_set_id text,
         object_type_id text,
         query_text text,
         total integer,
         generated_at text,
         lineage_version text,
         payload jsonb
       )
       on conflict (organization_id, space_id, namespace, object_set_id)
       do update set object_type_id = excluded.object_type_id,
                     query_text = excluded.query_text,
                     total = excluded.total,
                     generated_at = excluded.generated_at,
                     lineage_version = excluded.lineage_version,
                     payload = excluded.payload`,
        [batch.json]
      );
    }
    await replaceObjectSetMembersForCollections(
      client,
      group,
      (operation) => ({
        tenant: platformTenantScope(operation),
        namespace: operation.namespace,
        collectionKind: "object_set" as const,
        objectSetId: operation.objectSet.objectSetId,
        objectTypeId: operation.objectSet.objectTypeId,
        objectIds: operation.objectSet.objectIds
      })
    );
  }
}

export async function upsertPostgresSavedObjectSet(
  client: pg.PoolClient,
  operation: PlatformSavedObjectSetUpsertOperation
): Promise<void> {
  const tenant = await setPostgresTenantContext(client, operation);
  const record = operation.objectSet;
  await client.query(
    `insert into platform_saved_object_sets
      (organization_id, space_id, namespace, object_set_id, project_id, resource_id, resource_type, object_type_id,
       query_text, total, owner, security_policy_id, membership_version, lineage_version, saved_at, updated_at, payload)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15::timestamptz, $16::timestamptz, $17::jsonb)
     on conflict (organization_id, space_id, namespace, object_set_id)
     do update set project_id = excluded.project_id,
                   resource_id = excluded.resource_id,
                   resource_type = excluded.resource_type,
                   object_type_id = excluded.object_type_id,
                   query_text = excluded.query_text,
                   total = excluded.total,
                   owner = excluded.owner,
                   security_policy_id = excluded.security_policy_id,
                   membership_version = excluded.membership_version,
                   lineage_version = excluded.lineage_version,
                   saved_at = excluded.saved_at,
                   updated_at = excluded.updated_at,
                   payload = excluded.payload`,
    [
      tenant.organizationId,
      tenant.spaceId,
      operation.namespace,
      record.objectSetId,
      record.projectId ?? null,
      record.resourceId ?? null,
      record.resourceType ?? null,
      record.objectTypeId ?? null,
      record.queryText ?? null,
      record.total,
      record.owner ?? null,
      record.securityPolicyId ?? null,
      record.membershipVersion,
      record.lineageVersion ?? null,
      record.savedAt,
      record.updatedAt,
      serializedPostgresJsonbValue(record, { valueLabel: "saved ObjectSet" }).json
    ]
  );
  await lockPostgresSavedObjectSetSources(client, tenant, [operation]);
  await replaceObjectSetMembers(client, tenant, operation.namespace, "saved_object_set", record.objectSetId, record.objectTypeId, record.objectIds);
}

export async function deletePostgresSavedObjectSet(
  client: pg.PoolClient,
  operation: PlatformSavedObjectSetDeleteOperation
): Promise<void> {
  const tenant = await setPostgresTenantContext(client, operation);
  const key = [tenant.organizationId, tenant.spaceId, operation.namespace, operation.objectSetId];
  // A separate statement after acquiring the row lock sees dependencies committed by the previous lock holder.
  const locked = await client.query(
    `select object_set_id from platform_saved_object_sets
     where organization_id = $1
       and space_id = $2
       and namespace = $3
       and object_set_id = $4
       and membership_version = $5
       and ($6::jsonb is null or payload = $6::jsonb)
     for update`,
    [...key, operation.expectedMembershipVersion, operation.expectedRecord
      ? serializedPostgresJsonbValue(operation.expectedRecord, { valueLabel: "expected saved ObjectSet" }).json : null]
  );
  if (locked.rowCount !== 1) {
    throw new PlatformPersistenceConflictError("Saved ObjectSet changed or no longer exists. Refresh before deleting.");
  }
  await lockExpectedPostgresSavedObjectSetSources(client, tenant, operation.namespace, operation.expectedSourceRecords ?? []);
  const deleted = await client.query(
    `delete from platform_saved_object_sets
     where organization_id = $1 and space_id = $2 and namespace = $3 and object_set_id = $4
       and (not $5::boolean or $6::text is not distinct from (
         select snapshot_id from platform_object_index_snapshots
         where organization_id = $1 and space_id = $2 and namespace = $3 and is_latest
       ))
       and not exists (
         select 1 from platform_saved_object_sets dependent
         where dependent.organization_id = $1 and dependent.space_id = $2 and dependent.namespace = $3
           and dependent.object_set_id <> $4
           and dependent.payload->'derivation'->>'sourceObjectSetId' = $4
       )`,
    [...key, operation.expectedIndexSnapshotId !== undefined, operation.expectedIndexSnapshotId ?? null]
  );
  if (deleted.rowCount !== 1) {
    throw new PlatformPersistenceConflictError("The Object Index changed or another ObjectSet still uses this source. Refresh before deleting.");
  }
  await client.query(
    `delete from platform_object_set_members
     where organization_id = $1
       and space_id = $2
       and namespace = $3
       and collection_kind = 'saved_object_set'
       and object_set_id = $4`,
    key
  );
}

export async function upsertPostgresSavedObjectSets(
  client: pg.PoolClient,
  operations: PlatformSavedObjectSetUpsertOperation[]
): Promise<void> {
  if (!operations.length) return;
  for (const group of objectOperationTenantGroups(operations)) {
    await setPostgresTenantContext(client, group[0]);
    for (const batch of serializedPostgresJsonbBatches(group, (operation) => {
      const tenant = platformTenantScope(operation);
      const record = operation.objectSet;
      return {
        organization_id: tenant.organizationId,
        space_id: tenant.spaceId,
        namespace: operation.namespace,
        object_set_id: record.objectSetId,
        project_id: record.projectId ?? null,
        resource_id: record.resourceId ?? null,
        resource_type: record.resourceType ?? null,
        object_type_id: record.objectTypeId ?? null,
        query_text: record.queryText ?? null,
        total: record.total,
        owner: record.owner ?? null,
        security_policy_id: record.securityPolicyId ?? null,
        membership_version: record.membershipVersion,
        lineage_version: record.lineageVersion ?? null,
        saved_at: record.savedAt,
        updated_at: record.updatedAt,
        payload: record
      };
    }, { rowLabel: (row) => row.object_set_id })) {
      await client.query(
        `insert into platform_saved_object_sets
        (organization_id, space_id, namespace, object_set_id, project_id, resource_id, resource_type, object_type_id,
         query_text, total, owner, security_policy_id, membership_version, lineage_version, saved_at, updated_at, payload)
       select rows.organization_id, rows.space_id, rows.namespace, rows.object_set_id, rows.project_id,
              rows.resource_id, rows.resource_type, rows.object_type_id, rows.query_text, rows.total, rows.owner,
              rows.security_policy_id, rows.membership_version, rows.lineage_version, rows.saved_at::timestamptz,
              rows.updated_at::timestamptz, rows.payload
       from jsonb_to_recordset($1::jsonb) as rows(
         organization_id text,
         space_id text,
         namespace text,
         object_set_id text,
         project_id text,
         resource_id text,
         resource_type text,
         object_type_id text,
         query_text text,
         total integer,
         owner text,
         security_policy_id text,
         membership_version text,
         lineage_version text,
         saved_at text,
         updated_at text,
         payload jsonb
       )
       on conflict (organization_id, space_id, namespace, object_set_id)
       do update set project_id = excluded.project_id,
                     resource_id = excluded.resource_id,
                     resource_type = excluded.resource_type,
                     object_type_id = excluded.object_type_id,
                     query_text = excluded.query_text,
                     total = excluded.total,
                     owner = excluded.owner,
                     security_policy_id = excluded.security_policy_id,
                     membership_version = excluded.membership_version,
                     lineage_version = excluded.lineage_version,
                     saved_at = excluded.saved_at,
                     updated_at = excluded.updated_at,
                     payload = excluded.payload`,
        [batch.json]
      );
    }
    await lockPostgresSavedObjectSetSources(client, platformTenantScope(group[0]), group);
    await replaceObjectSetMembersForCollections(
      client,
      group,
      (operation) => ({
        tenant: platformTenantScope(operation),
        namespace: operation.namespace,
        collectionKind: "saved_object_set" as const,
        objectSetId: operation.objectSet.objectSetId,
        objectTypeId: operation.objectSet.objectTypeId,
        objectIds: operation.objectSet.objectIds
      })
    );
  }
}

export async function replacePostgresObjectSetMembersFromQuery(
  client: pg.PoolClient,
  operation: PlatformObjectSetMembersReplaceFromQueryOperation
): Promise<void> {
  const tenant = await setPostgresTenantContext(client, {
    ...operation,
    security: operation.query.security
  });
  if (operation.collectionKind === "saved_object_set") {
    // Take the same parent lock as deletion before touching the shared membership table.
    const parent = await client.query(
      `select object_set_id from platform_saved_object_sets
       where organization_id = $1 and space_id = $2 and namespace = $3 and object_set_id = $4
       for update`,
      [tenant.organizationId, tenant.spaceId, operation.namespace, operation.objectSetId]
    );
    if (parent.rowCount !== 1) {
      throw new PlatformPersistenceConflictError("Saved ObjectSet no longer exists. Refresh before replacing members.");
    }
  }
  await client.query(
    `delete from platform_object_set_members
     where organization_id = $1 and space_id = $2 and namespace = $3 and collection_kind = $4 and object_set_id = $5`,
    [tenant.organizationId, tenant.spaceId, operation.namespace, operation.collectionKind, operation.objectSetId]
  );
  const snapshotId = await latestObjectIndexSnapshotIdForMaterialization(client, tenant, operation.namespace);
  if (!snapshotId) return;
  const batchSize = objectSetMemberMaterializationBatchSize();
  let cursor: { updatedAt: string; objectId: string } | null = null;
  let ordinalBase = 0;
  while (true) {
    const params: unknown[] = [
      tenant.organizationId,
      tenant.spaceId,
      operation.namespace,
      operation.collectionKind,
      operation.objectSetId
    ];
    const where = objectSetMemberIndexedObjectWhere(params, operation.query);
    if (cursor) {
      params.push(cursor.updatedAt, cursor.objectId);
      where.push(`(updated_at < $${params.length - 1}::timestamptz or (updated_at = $${params.length - 1}::timestamptz and object_id < $${params.length}))`);
    }
    const ordinalBaseParam = pushParam(params, ordinalBase);
    const batchSizeParam = pushParam(params, batchSize);
    const result = await client.query(
      `with batch as (
         select object_type_id, object_id, updated_at
         from platform_active_indexed_objects_view objects
         where ${where.join(" and ")}
         order by updated_at desc, object_id desc
         limit $${batchSizeParam}
       ),
       inserted as (
         insert into platform_object_set_members
           (organization_id, space_id, namespace, collection_kind, object_set_id, ordinal, object_type_id, object_id)
         select $1, $2, $3, $4, $5,
                ($${ordinalBaseParam} + row_number() over (order by updated_at desc, object_id desc) - 1)::integer,
                object_type_id,
                object_id
         from batch
         returning object_id
       )
       select object_id, updated_at
       from batch
       order by updated_at desc, object_id desc`,
      params
    );
    if (!result.rows.length) break;
    ordinalBase += result.rows.length;
    const last = result.rows[result.rows.length - 1];
    cursor = {
      updatedAt: iso(last.updated_at),
      objectId: String(last.object_id)
    };
    if (result.rows.length < batchSize) break;
  }
  if (operation.collectionKind === "object_set") {
    await finalizePostgresTransientObjectSetQueryMembership(client, tenant, operation, ordinalBase);
  } else {
    await finalizePostgresSavedObjectSetQueryMembership(client, tenant, operation, snapshotId, ordinalBase);
  }
}

async function finalizePostgresTransientObjectSetQueryMembership(
  client: pg.PoolClient,
  tenant: Tenant,
  operation: PlatformObjectSetMembersReplaceFromQueryOperation,
  total: number
): Promise<void> {
  await client.query(
    `update platform_object_sets
     set total = $5::integer,
         payload = (payload - 'objectIdsCursor' - 'nextObjectIdsCursor') || jsonb_build_object(
           'total', $5::integer,
           'objectIdsTotal', $5::integer,
           'objectIdsTotalMode', 'exact',
           'objectIdsHasMore', $5::integer > coalesce(jsonb_array_length(payload -> 'objectIds'), 0)
         )
     where organization_id = $1 and space_id = $2 and namespace = $3
       and object_set_id = $4`,
    [
      tenant.organizationId,
      tenant.spaceId,
      operation.namespace,
      operation.objectSetId,
      total
    ]
  );
}

async function finalizePostgresSavedObjectSetQueryMembership(
  client: pg.PoolClient,
  tenant: Tenant,
  operation: PlatformObjectSetMembersReplaceFromQueryOperation,
  snapshotId: string,
  total: number
): Promise<void> {
  const membershipVersion = platformObjectSetQueryMembershipVersion({
    snapshotId,
    query: operation.query
  });
  const updated = await client.query(
    `update platform_saved_object_sets
     set total = $6::integer,
         membership_version = $7::text,
         payload = (payload - 'objectIdsCursor' - 'nextObjectIdsCursor') || jsonb_build_object(
           'total', $6::integer,
           'objectIdsTotal', $6::integer,
           'objectIdsTotalMode', 'exact',
           'objectIdsHasMore', $6::integer > coalesce(jsonb_array_length(payload -> 'objectIds'), 0),
           'membershipVersion', $7::text
         )
     where organization_id = $1 and space_id = $2 and namespace = $3
       and object_set_id = $4 and $5 = 'saved_object_set'`,
    [
      tenant.organizationId,
      tenant.spaceId,
      operation.namespace,
      operation.objectSetId,
      operation.collectionKind,
      total,
      membershipVersion
    ]
  );
  if (updated.rowCount !== 1) {
    throw new PlatformPersistenceConflictError("Saved ObjectSet membership could not be finalized.");
  }
}

export async function upsertPostgresObjectSetPolicy(
  client: pg.PoolClient,
  operation: PlatformObjectSetPolicyUpsertOperation
): Promise<void> {
  const tenant = await setPostgresTenantContext(client, operation);
  const policy = operation.policy;
  const expectedUpdatedAt = operation.expectedUpdatedAt;
  const conflictClause = expectedUpdatedAt === null
    ? "do nothing"
    : `do update set status = excluded.status,
                   public = excluded.public,
                   updated_at = excluded.updated_at,
                   updated_by = excluded.updated_by,
                   payload = excluded.payload${expectedUpdatedAt === undefined
      ? ""
      : " where platform_object_set_policies.updated_at = $10::timestamptz"}`;
  const result = await client.query(
    `insert into platform_object_set_policies
      (organization_id, space_id, namespace, policy_id, status, public, updated_at, updated_by, payload)
     values ($1, $2, $3, $4, $5, $6, $7::timestamptz, $8, $9::jsonb)
     on conflict (organization_id, space_id, namespace, policy_id)
     ${conflictClause}
     returning policy_id`,
    [
      tenant.organizationId,
      tenant.spaceId,
      operation.namespace,
      policy.policyId,
      policy.status ?? null,
      typeof policy.public === "boolean" ? policy.public : null,
      policy.updatedAt ?? new Date().toISOString(),
      policy.updatedBy ?? null,
      serializedPostgresJsonbValue(policy, { valueLabel: "ObjectSet policy" }).json,
      ...(typeof expectedUpdatedAt === "string" ? [expectedUpdatedAt] : [])
    ]
  );
  if (expectedUpdatedAt !== undefined && result.rowCount !== 1) {
    throw new PlatformPersistenceConflictError(`ObjectSet policy ${policy.policyId} changed before atomic write`);
  }
}

export async function upsertPostgresObjectSetPolicies(
  client: pg.PoolClient,
  operations: PlatformObjectSetPolicyUpsertOperation[]
): Promise<void> {
  if (!operations.length) return;
  if (operations.some((operation) => operation.expectedUpdatedAt !== undefined)) {
    throw new Error("conditional ObjectSet policy upserts must use the atomic single-row write path");
  }
  for (const group of objectOperationTenantGroups(operations)) {
    await setPostgresTenantContext(client, group[0]);
    for (const batch of serializedPostgresJsonbBatches(group, (operation) => {
      const tenant = platformTenantScope(operation);
      const policy = operation.policy;
      return {
        organization_id: tenant.organizationId,
        space_id: tenant.spaceId,
        namespace: operation.namespace,
        policy_id: policy.policyId,
        status: policy.status ?? null,
        public: typeof policy.public === "boolean" ? policy.public : null,
        updated_at: policy.updatedAt ?? new Date().toISOString(),
        updated_by: policy.updatedBy ?? null,
        payload: policy
      };
    }, { rowLabel: (row) => row.policy_id })) {
      await client.query(
        `insert into platform_object_set_policies
        (organization_id, space_id, namespace, policy_id, status, public, updated_at, updated_by, payload)
       select rows.organization_id, rows.space_id, rows.namespace, rows.policy_id, rows.status, rows.public,
              rows.updated_at::timestamptz, rows.updated_by, rows.payload
       from jsonb_to_recordset($1::jsonb) as rows(
         organization_id text,
         space_id text,
         namespace text,
         policy_id text,
         status text,
         public boolean,
         updated_at text,
         updated_by text,
         payload jsonb
       )
       on conflict (organization_id, space_id, namespace, policy_id)
       do update set status = excluded.status,
                     public = excluded.public,
                     updated_at = excluded.updated_at,
                     updated_by = excluded.updated_by,
                     payload = excluded.payload`,
        [batch.json]
      );
    }
  }
}

async function replaceObjectSetMembers(
  client: pg.PoolClient,
  tenant: Tenant,
  namespace: string,
  collectionKind: "object_set" | "saved_object_set",
  objectSetId: string,
  objectTypeId: string | undefined,
  objectIds: string[]
): Promise<void> {
  await client.query(
    `delete from platform_object_set_members
     where organization_id = $1 and space_id = $2 and namespace = $3 and collection_kind = $4 and object_set_id = $5`,
    [tenant.organizationId, tenant.spaceId, namespace, collectionKind, objectSetId]
  );
  for (const chunk of serializedPostgresJsonbBatches(objectIds, (objectId, ordinal) => ({
    ordinal,
    object_type_id: objectTypeId ?? null,
    object_id: objectId
  }))) {
    await client.query(
      `insert into platform_object_set_members
        (organization_id, space_id, namespace, collection_kind, object_set_id, ordinal, object_type_id, object_id)
       select $1, $2, $3, $4, $5, rows.ordinal, rows.object_type_id, rows.object_id
       from jsonb_to_recordset($6::jsonb) as rows(
         ordinal integer,
         object_type_id text,
         object_id text
       )`,
      [tenant.organizationId, tenant.spaceId, namespace, collectionKind, objectSetId, chunk.json]
    );
  }
}

type ObjectSetMemberCollection = {
  tenant: Tenant;
  namespace: string;
  collectionKind: "object_set" | "saved_object_set";
  objectSetId: string;
  objectTypeId?: string;
  objectIds: string[];
};

async function replaceObjectSetMembersForCollections<T>(
  client: pg.PoolClient,
  values: readonly T[],
  collectionFromValue: (value: T, index: number) => ObjectSetMemberCollection
): Promise<void> {
  for (const chunk of serializedPostgresJsonbBatches(values, (value, index) => {
    const collection = collectionFromValue(value, index);
    return {
      organization_id: collection.tenant.organizationId,
      space_id: collection.tenant.spaceId,
      namespace: collection.namespace,
      collection_kind: collection.collectionKind,
      object_set_id: collection.objectSetId
    };
  })) {
    await client.query(
      `delete from platform_object_set_members members
       using jsonb_to_recordset($1::jsonb) as rows(
         organization_id text,
         space_id text,
         namespace text,
         collection_kind text,
         object_set_id text
       )
       where members.organization_id = rows.organization_id
         and members.space_id = rows.space_id
         and members.namespace = rows.namespace
         and members.collection_kind = rows.collection_kind
         and members.object_set_id = rows.object_set_id`,
      [chunk.json]
    );
  }
  const collections = mappedPostgresValues(values, collectionFromValue);
  for (const chunk of serializedPostgresJsonbBatches(collectionMemberRows(collections), (member) => member)) {
    await client.query(
      `insert into platform_object_set_members
        (organization_id, space_id, namespace, collection_kind, object_set_id, ordinal, object_type_id, object_id)
       select rows.organization_id, rows.space_id, rows.namespace, rows.collection_kind, rows.object_set_id,
              rows.ordinal, rows.object_type_id, rows.object_id
       from jsonb_to_recordset($1::jsonb) as rows(
         organization_id text,
         space_id text,
         namespace text,
         collection_kind text,
         object_set_id text,
         ordinal integer,
         object_type_id text,
         object_id text
       )`,
      [chunk.json]
    );
  }
}

function* collectionMemberRows(
  collections: Iterable<ObjectSetMemberCollection>
): Generator<{
  organization_id: string;
  space_id: string;
  namespace: string;
  collection_kind: "object_set" | "saved_object_set";
  object_set_id: string;
  ordinal: number;
  object_type_id: string | null;
  object_id: string;
}> {
  for (const collection of collections) {
    for (const [ordinal, objectId] of collection.objectIds.entries()) {
      yield {
        organization_id: collection.tenant.organizationId,
        space_id: collection.tenant.spaceId,
        namespace: collection.namespace,
        collection_kind: collection.collectionKind,
        object_set_id: collection.objectSetId,
        ordinal,
        object_type_id: collection.objectTypeId ?? null,
        object_id: objectId
      };
    }
  }
}

function objectSetMemberIndexedObjectWhere(
  params: unknown[],
  options: PlatformObjectIndexObjectListOptions
): string[] {
  const where = [
    "organization_id = $1",
    "space_id = $2",
    "namespace = $3"
  ];
  if (options.objectTypeId) {
    params.push(options.objectTypeId);
    where.push(`object_type_id = $${params.length}`);
  }
  if (options.providerId) {
    params.push(options.providerId);
    where.push(`provider_id = $${params.length}`);
  }
  const query = options.query?.trim();
  if (query) {
    where.push("search_text <> ''");
    where.push(postgresObjectSearchPredicate(query, params));
  }
  where.push(...postgresObjectPropertyFilterPredicates(options.filters, params));
  const expression = postgresObjectFilterExpressionPredicate(options.filterExpression, params);
  if (expression) where.push(expression);
  addObjectSetMemberProjectScopeFilter(where, params, options);
  return where;
}

async function latestObjectIndexSnapshotIdForMaterialization(
  client: pg.PoolClient,
  tenant: { organizationId: string; spaceId: string },
  namespace: string
): Promise<string | undefined> {
  const result = await client.query(
    `select snapshot_id
     from platform_object_index_snapshots
     where organization_id = $1 and space_id = $2 and namespace = $3 and is_latest = true
     order by indexed_at desc
     limit 1`,
    [tenant.organizationId, tenant.spaceId, namespace]
  );
  return result.rows[0]?.snapshot_id ? String(result.rows[0].snapshot_id) : undefined;
}

function addObjectSetMemberProjectScopeFilter(
  where: string[],
  params: unknown[],
  options: PlatformObjectIndexObjectListOptions
): void {
  if (options.projectId) {
    if (options.resourceId) {
      params.push(projectDatasetDataSourceId(options.projectId, options.resourceId));
      where.push(`data_source_id = $${params.length}::text`);
      return;
    }
    params.push(`dataset:${escapePostgresLikePattern(encodeURIComponent(options.projectId))}:%`);
    where.push(`data_source_id like $${params.length}::text escape '\\'`);
    return;
  }
  if (options.scope !== "all") {
    where.push("(data_source_id is null or data_source_id not like 'dataset:%:%')");
  }
}

function objectSetMemberMaterializationBatchSize(): number {
  return boundedEnvInteger("PLATFORM_OBJECT_SET_MEMBER_MATERIALIZATION_BATCH_SIZE", 10000, 100, 50000);
}

function projectDatasetDataSourceId(projectId: string, resourceId: string): string {
  return `dataset:${encodeURIComponent(projectId)}:${encodeURIComponent(resourceId)}`;
}

function escapePostgresLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, (char) => `\\${char}`);
}

function boundedEnvInteger(name: string, defaultValue: number, minimum: number, maximum: number): number {
  const parsed = Number(envValue(name));
  if (!Number.isFinite(parsed)) return defaultValue;
  return Math.max(minimum, Math.min(Math.floor(parsed), maximum));
}

function pushParam(params: unknown[], value: unknown): number {
  params.push(value);
  return params.length;
}

function objectOperationTenantGroups<T extends PlatformTenantScope>(operations: readonly T[]): T[][] {
  const groups = new Map<string, T[]>();
  for (const operation of operations) {
    const tenant = platformTenantScope(operation);
    const key = `${tenant.organizationId}\u0000${tenant.spaceId}`;
    const group = groups.get(key);
    if (group) group.push(operation);
    else groups.set(key, [operation]);
  }
  return [...groups.values()];
}
