import pg from "pg";
import type { PlatformSecretMetadata } from "#shared/secrets";
import type {
  PlatformSecretPage,
  PlatformSecretPageOptions,
  PlatformSecretKeyIdCount,
  PlatformSecretDeleteOperation,
  PlatformSecretPersistence,
  PlatformSecretPersistenceFilters,
  PlatformSecretUpsertOperation,
  StoredPlatformSecretEnvelope
} from "../../../../platform/secrets/platform_secret_persistence.js";
import type { PlatformTenantScope } from "../../../../platform/tenancy/platform_tenant_scope.js";
import { platformTenantScope } from "../../../../platform/tenancy/platform_tenant_scope.js";
import { boundedLimit } from "../platform_persistence_postgres_model.js";
import {
  serializedPostgresJsonbBatches,
  serializedPostgresJsonbValue
} from "../platform_persistence_postgres_jsonb_batches.js";
import {
  queryPostgresTenant,
  setPostgresTenantContext
} from "../platform_persistence_postgres_tenant.js";

export async function upsertPostgresPlatformSecret(
  client: pg.PoolClient,
  operation: PlatformSecretUpsertOperation
): Promise<void> {
  const tenant = await setPostgresTenantContext(client, operation);
  const secret = operation.secret;
  await client.query(
    `insert into platform_secrets
      (organization_id, space_id, namespace, ref, scope, purpose, label, owner_user_id, owner_username,
       created_at, updated_at, updated_by, payload)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::timestamptz, $11::timestamptz, $12, $13::jsonb)
     on conflict (organization_id, space_id, namespace, ref)
     do update set scope = excluded.scope,
                   purpose = excluded.purpose,
                   label = excluded.label,
                   owner_user_id = excluded.owner_user_id,
                   owner_username = excluded.owner_username,
                   created_at = excluded.created_at,
                   updated_at = excluded.updated_at,
                   updated_by = excluded.updated_by,
                   payload = excluded.payload`,
    [
      tenant.organizationId,
      tenant.spaceId,
      operation.namespace,
      secret.ref,
      secret.scope,
      secret.purpose,
      secret.label ?? null,
      secret.ownerUserId ?? null,
      secret.ownerUsername ?? null,
      secret.createdAt,
      secret.updatedAt,
      secret.updatedBy ?? null,
      serializedPostgresJsonbValue(secret, { valueLabel: "platform secret metadata" }).json
    ]
  );
}

export async function deletePostgresPlatformSecret(
  client: pg.PoolClient,
  operation: PlatformSecretDeleteOperation
): Promise<void> {
  const tenant = await setPostgresTenantContext(client, operation);
  const result = await client.query(
    `delete from platform_secrets
     where organization_id = $1 and space_id = $2 and namespace = $3 and ref = $4`,
    [tenant.organizationId, tenant.spaceId, operation.namespace, operation.ref]
  );
  if (result.rowCount !== 1) throw new Error(`platform secret was not found: ${operation.ref}`);
}

export async function upsertPostgresPlatformSecrets(
  client: pg.PoolClient,
  operations: PlatformSecretUpsertOperation[]
): Promise<void> {
  for (const group of secretOperationTenantGroups(operations)) {
    await setPostgresTenantContext(client, group[0]);
    for (const batch of serializedPostgresJsonbBatches(group, (operation) => {
    const tenant = platformTenantScope(operation);
    const secret = operation.secret;
    return {
      organization_id: tenant.organizationId,
      space_id: tenant.spaceId,
      namespace: operation.namespace,
      ref: secret.ref,
      scope: secret.scope,
      purpose: secret.purpose,
      label: secret.label ?? null,
      owner_user_id: secret.ownerUserId ?? null,
      owner_username: secret.ownerUsername ?? null,
      created_at: secret.createdAt,
      updated_at: secret.updatedAt,
      updated_by: secret.updatedBy ?? null,
      payload: secret
    };
    }, { rowLabel: (row) => row.ref })) {
      await client.query(
      `insert into platform_secrets
        (organization_id, space_id, namespace, ref, scope, purpose, label, owner_user_id, owner_username,
         created_at, updated_at, updated_by, payload)
       select rows.organization_id, rows.space_id, rows.namespace, rows.ref, rows.scope, rows.purpose,
              rows.label, rows.owner_user_id, rows.owner_username, rows.created_at::timestamptz,
              rows.updated_at::timestamptz, rows.updated_by, rows.payload
       from jsonb_to_recordset($1::jsonb) as rows(
         organization_id text,
         space_id text,
         namespace text,
         ref text,
         scope text,
         purpose text,
         label text,
         owner_user_id text,
         owner_username text,
         created_at text,
         updated_at text,
         updated_by text,
         payload jsonb
       )
       on conflict (organization_id, space_id, namespace, ref)
       do update set scope = excluded.scope,
                     purpose = excluded.purpose,
                     label = excluded.label,
                     owner_user_id = excluded.owner_user_id,
                     owner_username = excluded.owner_username,
                     created_at = excluded.created_at,
                     updated_at = excluded.updated_at,
                     updated_by = excluded.updated_by,
                     payload = excluded.payload`,
        [batch.json]
      );
    }
  }
}

function secretOperationTenantGroups<T extends PlatformTenantScope>(operations: T[]): T[][] {
  const groups = new Map<string, T[]>();
  for (const operation of operations) {
    const tenant = platformTenantScope(operation);
    const key = `${tenant.organizationId}\u0000${tenant.spaceId}`;
    const group = groups.get(key) ?? [];
    group.push(operation);
    groups.set(key, group);
  }
  return [...groups.values()];
}

export class PostgresPlatformSecretPersistence implements PlatformSecretPersistence {
  constructor(
    private readonly pool: pg.Pool,
    private readonly ready: () => Promise<void>
  ) {}

  async getSecret(
    namespace: string,
    ref: string,
    tenantScope: PlatformTenantScope = {}
  ): Promise<StoredPlatformSecretEnvelope | null> {
    await this.ready();
    const tenant = platformTenantScope(tenantScope);
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select payload
       from platform_secrets
       where organization_id = $1 and space_id = $2 and namespace = $3 and ref = $4
       limit 1`,
      [tenant.organizationId, tenant.spaceId, namespace, ref]
    );
    return (result.rows[0]?.payload as StoredPlatformSecretEnvelope | undefined) ?? null;
  }

  async deleteSecret(
    namespace: string,
    ref: string,
    tenantScope: PlatformTenantScope = {}
  ): Promise<PlatformSecretMetadata | null> {
    await this.ready();
    const tenant = platformTenantScope(tenantScope);
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `delete from platform_secrets
       where organization_id = $1 and space_id = $2 and namespace = $3 and ref = $4
       returning ref, scope, purpose, label, owner_user_id, owner_username, created_at, updated_at, updated_by`,
      [tenant.organizationId, tenant.spaceId, namespace, ref]
    );
    return result.rows[0] ? rowToMetadata(result.rows[0]) : null;
  }

  async listSecrets(
    namespace: string,
    limit = 500,
    filters: PlatformSecretPersistenceFilters = {}
  ): Promise<PlatformSecretMetadata[]> {
    return (await this.listSecretsPage(namespace, { ...filters, limit })).secrets;
  }

  async listSecretsPage(
    namespace: string,
    options: PlatformSecretPageOptions = {}
  ): Promise<PlatformSecretPage> {
    await this.ready();
    const tenant = platformTenantScope(options);
    const clauses = [
      "organization_id = $1",
      "space_id = $2",
      "namespace = $3"
    ];
    const values: Array<string | number> = [tenant.organizationId, tenant.spaceId, namespace];
    if (options.scope) {
      values.push(options.scope);
      clauses.push(`scope = $${values.length}`);
    }
    if (options.purpose) {
      values.push(options.purpose);
      clauses.push(`purpose = $${values.length}`);
    }
    const ownerUserId = cleanOptionalString(options.owner?.userId);
    const ownerUsername = cleanOptionalString(options.owner?.username)?.toLowerCase();
    if (ownerUserId || ownerUsername) {
      const ownerClauses: string[] = [];
      if (ownerUserId) {
        values.push(ownerUserId);
        ownerClauses.push(`owner_user_id = $${values.length}`);
      }
      if (ownerUsername) {
        values.push(ownerUsername);
        ownerClauses.push(`lower(owner_username) = $${values.length}`);
      }
      clauses.push(`(${ownerClauses.join(" or ")})`);
    }
    if (options.cursor) {
      const updatedAtParam = values.push(options.cursor.updatedAt);
      const refParam = values.push(options.cursor.ref);
      clauses.push(`(
        updated_at < $${updatedAtParam}::timestamptz
        or (updated_at = $${updatedAtParam}::timestamptz and ref > $${refParam})
      )`);
    }
    const limit = boundedLimit(options.limit ?? 500, 100, 500);
    values.push(limit + 1);
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select ref, scope, purpose, label, owner_user_id, owner_username, created_at, updated_at, updated_by
       from platform_secrets
       where ${clauses.join(" and ")}
       order by updated_at desc, ref asc
       limit $${values.length}`,
      values
    );
    const rows = result.rows.slice(0, limit);
    const last = result.rows.length > limit ? rows.at(-1) : undefined;
    return {
      secrets: rows.map((row) => rowToMetadata(row)),
      ...(last ? { nextCursor: { updatedAt: isoText(last.updated_at), ref: String(last.ref) } } : {})
    };
  }

  async countSecretsByKeyId(
    namespace: string,
    excludedRef: string,
    tenantScope: PlatformTenantScope = {}
  ): Promise<PlatformSecretKeyIdCount[]> {
    await this.ready();
    const tenant = platformTenantScope(tenantScope);
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select coalesce(payload ->> 'keyId', '') as key_id, count(*)::bigint as secret_count
       from platform_secrets
       where organization_id = $1 and space_id = $2 and namespace = $3 and ref <> $4
       group by payload ->> 'keyId'
       order by key_id asc`,
      [tenant.organizationId, tenant.spaceId, namespace, excludedRef]
    );
    return result.rows.map((row) => ({
      keyId: String(row.key_id ?? ""),
      secretCount: Number(row.secret_count)
    }));
  }
}

function rowToMetadata(row: pg.QueryResultRow): PlatformSecretMetadata {
  return {
    kind: "platform_secret_ref",
    scope: row.scope,
    purpose: row.purpose,
    ref: row.ref,
    ...(cleanOptionalString(row.label) ? { label: cleanOptionalString(row.label) } : {}),
    ...(cleanOptionalString(row.owner_user_id) ? { ownerUserId: cleanOptionalString(row.owner_user_id) } : {}),
    ...(cleanOptionalString(row.owner_username) ? { ownerUsername: cleanOptionalString(row.owner_username) } : {}),
    createdAt: isoText(row.created_at),
    updatedAt: isoText(row.updated_at),
    ...(cleanOptionalString(row.updated_by) ? { updatedBy: cleanOptionalString(row.updated_by) } : {}),
    status: "configured"
  };
}

function isoText(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function cleanOptionalString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}
