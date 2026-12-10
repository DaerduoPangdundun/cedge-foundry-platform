import type pg from "pg";
import type { PlatformObjectRecord } from "#shared/objects";
import type {
  PlatformObjectIndexLinkListOptions,
  PlatformObjectIndexLinkTraversalReader,
  PlatformObjectIndexObjectRef,
  PlatformObjectIndexRecordLookupOptions,
  PlatformObjectIndexSecurityPlan,
  PlatformObjectLinkRecord
} from "../../../../platform/objects/index/platform_object_index_persistence.js";
import { platformTenantScope, type PlatformTenantScope } from "../../../../platform/tenancy/platform_tenant_scope.js";
import { postgresObjectSecurityPredicate } from "../platform_object_security_sql.js";
import { boundedLimit } from "../platform_persistence_postgres_model.js";
import {
  releasePostgresTenantClient,
  setPostgresTenantContext,
  type PostgresTenantSecurityScope
} from "../platform_persistence_postgres_tenant.js";
import { indexedObjectsFromActiveLocators, unique } from "./platform_persistence_postgres_object_index_query.js";
import { queryPostgresObjectIndexPage } from "./platform_persistence_postgres_object_index_page.js";

type ObjectLinkReadQuery = (
  scope: PostgresTenantSecurityScope,
  sql: string,
  params: unknown[]
) => Promise<pg.QueryResult>;

export function createPostgresObjectIndexLinkReader(query: ObjectLinkReadQuery) {
  return {
    async getObject(
      namespace: string,
      objectTypeId: string,
      objectId: string,
      options: PlatformTenantScope & { security: PlatformObjectIndexSecurityPlan }
    ): Promise<PlatformObjectRecord | null> {
      const tenant = platformTenantScope(options);
      const params: unknown[] = [tenant.organizationId, tenant.spaceId, namespace, `${objectTypeId}:${objectId}`];
      const securityPredicate = postgresObjectSecurityPredicate(options.security, params);
      const result = await query(
        { ...tenant, security: options.security },
        `select payload
         from platform_active_indexed_objects_view objects
         where organization_id = $1 and space_id = $2 and namespace = $3
           and object_key = $4
           and ${securityPredicate}
         limit 1`,
        params
      );
      return (result.rows[0]?.payload as PlatformObjectRecord | undefined) ?? null;
    },

    async getObjects(
      namespace: string,
      refs: PlatformObjectIndexObjectRef[],
      options: PlatformObjectIndexRecordLookupOptions
    ): Promise<PlatformObjectRecord[]> {
      if (!refs.length) return [];
      const tenant = platformTenantScope(options);
      const objectKeys = unique(refs.map((ref) => `${ref.objectTypeId}:${ref.objectId}`)).slice(0, 1000);
      const params: unknown[] = [tenant.organizationId, tenant.spaceId, namespace, objectKeys];
      const { expectedSnapshotId } = options;
      const objectsSource = expectedSnapshotId === undefined
        ? "platform_active_indexed_objects_view"
        : indexedObjectsFromActiveLocators("active.object_key = any($4::text[])");
      const securityPredicate = postgresObjectSecurityPredicate(options.security, params);
      const sql = `select payload${expectedSnapshotId === undefined ? "" : ", array_position($4::text[], object_key) as key_ordinal"}
         from ${objectsSource} objects
         where organization_id = $1 and space_id = $2 and namespace = $3
           and object_key = any($4::text[])
           and ${securityPredicate}
         order by array_position($4::text[], object_key)`;
      const read = (statement: string, values: unknown[]) => query({ ...tenant, security: options.security }, statement, values);
      const result = expectedSnapshotId === undefined
        ? await read(sql, params)
        : await queryPostgresObjectIndexPage(read, sql, params, expectedSnapshotId, "requested");
      return result.rows.filter((row) => row.payload != null).map((row) => row.payload as PlatformObjectRecord);
    },

    async listLinks(namespace: string, options: PlatformObjectIndexLinkListOptions): Promise<PlatformObjectLinkRecord[]> {
      const tenant = platformTenantScope(options);
      const params: unknown[] = [tenant.organizationId, tenant.spaceId, namespace];
      const read = (statement: string, values: unknown[]) => query(
        { ...tenant, sourceSecurity: options.sourceSecurity, linkedSecurity: options.linkedSecurity },
        statement,
        values
      );
      const normalize = (values?: string[]) => Array.from(new Set(values?.map((value) => value.trim()).filter(Boolean) ?? []));
      const sourceIds = normalize(options.sourceObjectIds);
      const linkTypeIds = normalize(options.linkTypeIds);
      const limit = boundedLimit(options.limit ?? 100, 100, 1001);
      if (options.expectedSnapshotId && options.sourceObjectTypeId && options.targetObjectTypeId
        && !options.sourceObjectId && !options.targetObjectId && !options.linkTypeId
        && sourceIds.length > 0 && sourceIds.length <= 1000 && linkTypeIds.length > 0 && linkTypeIds.length <= 1000) {
        const result = await queryPostgresObjectIndexPage(
          read,
          "select * from public.platform_visible_active_typed_link_page($1,$2,$3,$4,$5,$6,$7,$8,$9)",
          [...params, options.expectedSnapshotId, options.sourceObjectTypeId, sourceIds, options.targetObjectTypeId, linkTypeIds, limit],
          options.expectedSnapshotId,
          "links"
        );
        return result.rows.filter((row) => row.payload != null).map((row) => row.payload as PlatformObjectLinkRecord);
      }
      const restrict = (ids: string[], exact: string | undefined) => {
        if (!exact) return ids.length ? ids : null;
        return ids.length && !ids.includes(exact) ? [] : [exact];
      };
      params.push(
        options.expectedSnapshotId ?? null,
        options.sourceObjectTypeId || null,
        restrict(sourceIds, options.sourceObjectId),
        options.targetObjectTypeId || null,
        options.targetObjectId ? [options.targetObjectId] : null,
        restrict(linkTypeIds, options.linkTypeId),
        limit
      );
      const columns = options.expectedSnapshotId === undefined ? "payload" : "payload, updated_at, target_object_id, source_object_id, link_key";
      const sql = `select ${columns}
         from public.platform_visible_active_object_links($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
         order by updated_at desc, target_object_id desc, source_object_id desc, link_key desc`;
      const result = options.expectedSnapshotId === undefined
        ? await read(sql, params)
        : await queryPostgresObjectIndexPage(read, sql, params, options.expectedSnapshotId, "links");
      return result.rows.filter((row) => row.payload != null).map((row) => row.payload as PlatformObjectLinkRecord);
    }
  } satisfies PlatformObjectIndexLinkTraversalReader;
}

export async function withPostgresObjectLinkReadSnapshot<T>(
  pool: pg.Pool,
  scope: PlatformTenantScope,
  read: (reader: PlatformObjectIndexLinkTraversalReader) => Promise<T>
): Promise<T> {
  const tenant = platformTenantScope(scope);
  const client = await pool.connect();
  let acceptingReads = true;
  let pending = Promise.resolve();
  let operationFailed = false;
  let discard: Error | undefined;

  const reader = createPostgresObjectIndexLinkReader(async (readScope, sql, params) => {
    if (!acceptingReads) throw new Error("The Object Link traversal read snapshot has closed.");
    if (readScope.organizationId !== tenant.organizationId || readScope.spaceId !== tenant.spaceId) {
      throw new Error("An Object Link traversal read must stay in its transaction tenant.");
    }
    // Each statement uses its own Object Security context. Keep context setup and
    // its statement together on the client, including when reads overlap.
    const result = pending.then(async () => {
      await setPostgresTenantContext(client, readScope);
      return client.query(sql, params);
    });
    pending = result.then(() => undefined, () => undefined);
    return result;
  });

  try {
    await client.query("begin transaction isolation level repeatable read read only");
    const result = await read(reader);
    acceptingReads = false;
    await pending;
    await client.query("commit");
    return result;
  } catch (error) {
    operationFailed = true;
    acceptingReads = false;
    await pending;
    try {
      await client.query("rollback");
    } catch (cleanupError) {
      discard = cleanupError instanceof Error ? cleanupError : new Error(String(cleanupError));
    }
    throw error;
  } finally {
    if (discard) client.release(discard);
    else await releasePostgresTenantClient(client, operationFailed);
  }
}
