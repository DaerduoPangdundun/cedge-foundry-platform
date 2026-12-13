import {PLATFORM_AUTH_USER_SELECT, readPostgresAuthorizationModel, readPostgresObjectSecurityPrincipalInputs, readPostgresObjectSecurityPrincipalInputsOnClient} from "./platform_auth_postgres_principal_inputs.js";
﻿import pg from "pg";
import {
  DEFAULT_PLATFORM_AUTH_REALM_ID,
  DEFAULT_PLATFORM_ORGANIZATION_ID,
  DEFAULT_PLATFORM_SPACE_ID,
  iso,
  normalizeId,
  PlatformAuthError,
  type PlatformAuthStoredApiKey,
  type PlatformAuthAuditEventQuery,
  type PlatformAuthAuthorizationModelResponse,
  type PlatformAuthStoredEvent,
  type PlatformAuthStoredGroup,
  type PlatformAuthStoredIdentitySource,
  type PlatformAuthStoredSession,
  type PlatformAuthStoredServiceAccount,
  type PlatformAuthStoredUser
} from "../model/platform_auth_model.js";
import { attachPostgresPoolErrorBoundary } from "../../../core/persistence/postgres/platform_postgres_pool_error_boundary.js";
import { appendPostgresEvent } from "../../../core/persistence/postgres/platform_persistence_postgres_append.js";
import { upsertPostgresProject } from "../../../core/persistence/postgres/domains/platform_persistence_postgres_project_resources.js";
import { foundryRuntimeId } from "../../../core/runtime/runtime_env.js";
import {
  queryPostgresTenant,
  withPostgresTenantClient
} from "../../../core/persistence/postgres/platform_persistence_postgres_tenant.js";
import type { PlatformTenantScope, ResolvedPlatformTenantScope } from "../../tenancy/platform_tenant_scope.js";
import { platformTenantScope } from "../../tenancy/platform_tenant_scope.js";
import type {
  PlatformAuthHumanExecutionReadPorts,
  PlatformAuthGroupDirectoryOptions,
  PlatformAuthProvisionedLoginCommit,
  PlatformAuthProjectPrincipalDirectoryOptions,
  PlatformAuthProjectPrincipalRecord,
  PlatformAuthRepository,
  PlatformAuthSessionListOptions,
  PlatformAuthUserDirectoryOptions
} from "./platform_auth_repository.js";
import {
  apiKeyTenantScope,
  eventTenantScope,
  groupTenantScope,
  groupMetadata,
  identitySourceMetadata,
  isPlatformSecretRef,
  mapExternalIdentities,
  mapMfa,
  mapPrincipalSecurityMetadata,
  mapPasswordRecovery,
  mapPasswordRecoveryCode,
  mapPasswordRisk,
  mapProvisioningMode,
  normalizeEventLimit,
  normalizeListLimit,
  objectRecord,
  serviceAccountTenantScope,
  sessionTenantScope,
  textArray,
  userMetadata,
  userTenantScope
} from "./platform_auth_postgres_repository_helpers.js";
import { PLATFORM_AUTH_SESSION_LAST_SEEN_WRITE_INTERVAL_MS } from "../sessions/platform_auth_session_model.js";
import {
  mapPostgresPlatformAuthSession,
  platformAuthSessionMetadata,
  platformAuthUsageLedgerStartSql,
  rotatePostgresNativeSession
} from "./platform_auth_postgres_native_sessions.js";

const { Pool } = pg;
// Bind the deletion to the same space in which RLS exposes the owning service account.
// Deleting a backing user otherwise cascades through accounts and keys without their lifecycle audit.
const DELETE_MANAGED_USER = `delete from platform_auth_users
  where user_id = $1 and organization_id = $2 and default_space_id = $3
    and not exists (
      select account.user_id from platform_auth_service_accounts account
      where account.organization_id = platform_auth_users.organization_id
        and account.user_id = platform_auth_users.user_id
    )`;

const PLATFORM_AUTH_POSTGRES_APPLICATION_NAME = "foundry-platform-api-auth";
const PLATFORM_AUTH_POSTGRES_TIMEOUT_MS = 30_000;
const PLATFORM_AUTH_POSTGRES_CONNECTION_TIMEOUT_MS = 5_000;

function stripeAccountDeletionError(error: unknown): unknown {
  if (error instanceof pg.DatabaseError && error.code === "23503" && error.constraint === "platform_auth_user_stripe_billing_open") {
    return new PlatformAuthError("Resolve the user's Stripe checkout or subscription before deleting the account", 409, {
      code: "AUTH_STRIPE_BILLING_OPEN"
    });
  }
  return error;
}

const PLATFORM_AUTH_PROJECT_PRINCIPALS_CTE = `with principals as (
  select user_id as principal_id, 'user'::text as principal_type, display_name, status,
         case when status = 'active' then 0 else 1 end as status_rank, 0 as type_rank
  from platform_auth_users
  where organization_id = $1
  union all
  select group_id as principal_id, 'group'::text as principal_type, display_name, status,
         case when status = 'active' then 0 else 1 end as status_rank, 1 as type_rank
  from platform_auth_groups
  where organization_id = $1
)`;

interface PlatformAuthProjectPrincipalRow {
  principal_id: string;
  principal_type: "user" | "group";
  display_name: string;
  status: "active" | "disabled";
}

function platformAuthProjectPrincipalWhere(
  options: Pick<PlatformAuthProjectPrincipalDirectoryOptions, "search" | "principalType" | "status">,
  values: unknown[]
): string[] {
  const where: string[] = [];
  if (options.principalType) {
    values.push(options.principalType);
    where.push(`principal_type = $${values.length}`);
  }
  if (options.status) {
    values.push(options.status);
    where.push(`status = $${values.length}`);
  }
  const search = options.search?.trim().toLowerCase();
  if (search) {
    values.push(`%${search.replace(/[\\%_]/gu, "\\$&")}%`);
    where.push(`(lower(display_name) like $${values.length} escape '\\' or lower(principal_id) like $${values.length} escape '\\')`);
  }
  return where;
}
/** Persists edition-specific registration state within the identity transaction. */
export type PlatformAuthRegistrationTransactionHook = (registration: {
  client: pg.PoolClient;
  tenant: ResolvedPlatformTenantScope;
  userId: string;
  issuedAt: string;
}) => Promise<void>;

export class PostgresPlatformAuthRepository implements PlatformAuthRepository {
  readonly backend = "postgres" as const;
  private readonly pool: pg.Pool;

  constructor(connectionString: string, private readonly onRegistrationTransaction?: PlatformAuthRegistrationTransactionHook) {
    this.pool = new Pool({
      connectionString,
      max: 4,
      application_name: PLATFORM_AUTH_POSTGRES_APPLICATION_NAME,
      statement_timeout: PLATFORM_AUTH_POSTGRES_TIMEOUT_MS,
      connectionTimeoutMillis: PLATFORM_AUTH_POSTGRES_CONNECTION_TIMEOUT_MS,
      idleTimeoutMillis: PLATFORM_AUTH_POSTGRES_TIMEOUT_MS
    });
    attachPostgresPoolErrorBoundary({
      pool: this.pool,
      label: "platform-auth-postgres"
    });
  }

  async ready(): Promise<void> {
    await this.pool.query("select 1");
  }

  async readAuthorizationModel(): Promise<PlatformAuthAuthorizationModelResponse | null> {
    return readPostgresAuthorizationModel(this.pool);
  }

  /** One finite human checkpoint, three fresh autocommit SELECTs, one tenant context. */
  async withHumanExecutionReadScope<T>(userId: string, scope: PlatformTenantScope,
    work: (ports: PlatformAuthHumanExecutionReadPorts) => Promise<T>): Promise<T> {
    const captured = platformTenantScope({...scope}), actor = userId;
    const tenant = {organizationId: captured.organizationId, spaceId: captured.spaceId};
    return withPostgresTenantClient(this.pool, tenant, async client => {
      let active = true, busy = false, phase = 0, failed = false, failure: unknown;
      const pending = new Set<Promise<unknown>>();
      const read = <V>(expected: number, query: () => Promise<V>): Promise<V> => {
        if (!active) return Promise.reject(new PlatformAuthError("Human identity checkpoint is closed", 503));
        if (failed) return Promise.reject(failure);
        if (busy || phase !== expected) {failed = true;failure = new PlatformAuthError("Human identity checkpoint read order is invalid", 503);return Promise.reject(failure); }
        busy = true;
        const task = (async () => {try {const value = await query(); phase++; return value;}
          catch (error) {failed = true; failure = error; throw error;} finally {busy = false;}})();
        pending.add(task);void task.then(() => pending.delete(task), () => pending.delete(task));return task;
      };
      const ports: PlatformAuthHumanExecutionReadPorts = Object.freeze({
        readServiceAccount: () => read(phase === 0 ? 0 : 2, async () => {
          const result = await client.query(`select * from platform_auth_service_accounts
       where organization_id = $1 and default_space_id = $2 and user_id = $3
       limit 1`, [tenant.organizationId, tenant.spaceId, actor]);
          return result.rows[0] ? this.mapServiceAccount(result.rows[0]) : null;
        }),
        readPrincipalInputs: () => read(1, () => readPostgresObjectSecurityPrincipalInputsOnClient(client, actor, tenant,
          {mapUser: this.mapUser.bind(this), mapGroup: this.mapGroup.bind(this)}))
      });
      let returned = false;
      try {const value = await work(ports);if (failed) throw failure;returned = true;return value;}
      finally {active = false;await Promise.allSettled([...pending]);if (returned && failed) throw failure;}
    });
  }

  async readObjectSecurityPrincipalInputs(userId: string, scope: PlatformTenantScope = {}): Promise<import("./platform_auth_repository.js").PlatformAuthObjectSecurityPrincipalInputs> {
    return readPostgresObjectSecurityPrincipalInputs(this.pool, userId, scope, {mapUser: this.mapUser.bind(this), mapGroup: this.mapGroup.bind(this)});
  }

  async upsertAuthorizationModel(model: PlatformAuthAuthorizationModelResponse): Promise<void> {
    const client = await this.pool.connect();
    try {
      await client.query("begin");
      for (const permission of model.permissions) {
        await client.query(
          `insert into platform_auth_permissions
            (permission_id, label, description, category, grants_all, built_in, status, updated_at)
           values ($1, $2, $3, $4, $5, $6, 'active', now())
           on conflict (permission_id) do update set
             label = excluded.label,
             description = excluded.description,
             category = excluded.category,
             grants_all = excluded.grants_all,
             built_in = excluded.built_in,
             status = 'active',
             updated_at = now()`,
          [
            permission.id,
            permission.label,
            permission.description,
            permission.category,
            permission.grantsAll === true,
            permission.builtIn !== false
          ]
        );
      }

      for (const role of model.roles) {
        await client.query(
          `insert into platform_auth_roles
            (role_id, label, description, built_in, status, updated_at)
           values ($1, $2, $3, $4, 'active', now())
           on conflict (role_id) do update set
             label = excluded.label,
             description = excluded.description,
             built_in = excluded.built_in,
             status = 'active',
             updated_at = now()`,
          [role.id, role.label, role.description, role.builtIn !== false]
        );
        await client.query("delete from platform_auth_role_permissions where role_id = $1", [role.id]);
        for (const permissionId of role.permissions) {
          await client.query(
            `insert into platform_auth_role_permissions (role_id, permission_id)
             values ($1, $2)
             on conflict do nothing`,
            [role.id, permissionId]
          );
        }
      }
      const builtInRoleIds = model.roles.filter((role) => role.builtIn).map((role) => role.id);
      await client.query(
        `delete from platform_auth_role_permissions
         where role_id in (
           select role_id from platform_auth_roles
           where built_in = true and not (role_id = any($1::text[]))
         )`,
        [builtInRoleIds]
      );
      await client.query(
        `delete from platform_auth_roles
         where built_in = true and not (role_id = any($1::text[]))`,
        [builtInRoleIds]
      );

      for (const roleSet of model.roleSets) {
        await client.query(
          `insert into platform_auth_role_sets
            (role_set_id, scope, label, description, built_in, status, updated_at)
           values ($1, $2, $3, $4, $5, 'active', now())
           on conflict (role_set_id) do update set
             scope = excluded.scope,
             label = excluded.label,
             description = excluded.description,
             built_in = excluded.built_in,
             status = 'active',
             updated_at = now()`,
          [roleSet.id, roleSet.scope, roleSet.label, roleSet.description, roleSet.builtIn !== false]
        );
        await client.query("delete from platform_auth_role_set_columns where role_set_id = $1", [roleSet.id]);
        await client.query("delete from platform_auth_role_set_operation_groups where role_set_id = $1", [roleSet.id]);

        for (const [index, column] of roleSet.columns.entries()) {
          await client.query(
            `insert into platform_auth_role_set_columns
              (role_set_id, column_id, label, description, permissions, includes, sort_order)
             values ($1, $2, $3, $4, $5, $6, $7)`,
            [roleSet.id, column.id, column.label, column.description, column.permissions, column.includes ?? [], index]
          );
        }

        for (const [groupIndex, group] of roleSet.operationGroups.entries()) {
          await client.query(
            `insert into platform_auth_role_set_operation_groups
              (role_set_id, group_id, label, sort_order)
             values ($1, $2, $3, $4)`,
            [roleSet.id, group.id, group.label, groupIndex]
          );
          for (const [operationIndex, operation] of group.operations.entries()) {
            await client.query(
              `insert into platform_auth_role_set_operations
                (role_set_id, group_id, operation_id, label, description, grants, sort_order)
               values ($1, $2, $3, $4, $5, $6, $7)`,
              [roleSet.id, group.id, operation.id, operation.label, operation.description ?? null, operation.grants, operationIndex]
            );
          }
        }
      }
      await client.query("commit");
    } catch (error) {
      await client.query("rollback");
      throw error;
    } finally {
      client.release();
    }
  }

  async countUsers(scope: PlatformTenantScope = {}): Promise<number> {
    const tenant = platformTenantScope(scope);
    const result = await queryPostgresTenant(
      this.pool,
      scope,
      "select count(*)::int as count from platform_auth_users where organization_id = $1",
      [tenant.organizationId]
    );
    return Number(result.rows[0]?.count ?? 0);
  }

  async countUsersByStatus(scope: PlatformTenantScope = {}) {
    const tenant = platformTenantScope(scope);
    const result = await queryPostgresTenant(
      this.pool,
      scope,
      `select count(*)::int as total,
              count(*) filter (where status = 'active')::int as active,
              count(*) filter (where status = 'disabled')::int as disabled,
              count(*) filter (where email is not null and email <> '')::int as with_email,
              count(*) filter (where jsonb_array_length(external_identities) > 0)::int as with_external_identity
       from platform_auth_users
       where organization_id = $1`,
      [tenant.organizationId]
    );
    return {
      active: Number(result.rows[0]?.active ?? 0),
      disabled: Number(result.rows[0]?.disabled ?? 0),
      total: Number(result.rows[0]?.total ?? 0),
      withEmail: Number(result.rows[0]?.with_email ?? 0),
      withExternalIdentity: Number(result.rows[0]?.with_external_identity ?? 0)
    };
  }

  async countUsersByRealm(realmId: string, scope: PlatformTenantScope = {}): Promise<number> {
    const tenant = platformTenantScope(scope);
    const result = await queryPostgresTenant(
      this.pool,
      scope,
      `select count(*)::int as count
       from platform_auth_users
       where organization_id = $1 and realm_id = $2`,
      [tenant.organizationId, realmId]
    );
    return Number(result.rows[0]?.count ?? 0);
  }

  async countUsersByGroup(groupId: string, scope: PlatformTenantScope = {}): Promise<number> {
    const tenant = platformTenantScope(scope);
    const result = await queryPostgresTenant(
      this.pool,
      scope,
      `select count(*)::int as count
       from platform_auth_user_group_memberships
       where organization_id = $1 and group_id = $2`,
      [tenant.organizationId, groupId]
    );
    return Number(result.rows[0]?.count ?? 0);
  }

  async listUsers(scope: PlatformTenantScope = {}): Promise<PlatformAuthStoredUser[]> {
    const tenant = platformTenantScope(scope);
    const result = await queryPostgresTenant(
      this.pool,
      scope,
      `select ${PLATFORM_AUTH_USER_SELECT}
       from platform_auth_users users
       where users.organization_id = $1
       order by users.username asc, users.user_id asc`,
      [tenant.organizationId]
    );
    return result.rows.map((row) => this.mapUser(row));
  }

  async listUserDirectory(
    scope: PlatformTenantScope = {},
    options: PlatformAuthUserDirectoryOptions
  ): Promise<PlatformAuthStoredUser[]> {
    const tenant = platformTenantScope(scope);
    const values: unknown[] = [tenant.organizationId];
    const where = ["users.organization_id = $1"];
    if (options.cursorUsername && options.cursorUserId) {
      values.push(options.cursorUsername, options.cursorUserId);
      where.push(`(users.username, users.user_id) > ($${values.length - 1}, $${values.length})`);
    }
    values.push(options.limit);
    const result = await queryPostgresTenant(
      this.pool,
      scope,
      `select ${PLATFORM_AUTH_USER_SELECT}
       from platform_auth_users users
       where ${where.join(" and ")}
       order by users.username asc, users.user_id asc
       limit $${values.length}`,
      values
    );
    return result.rows.map((row) => this.mapUser(row));
  }

  async listUsersByIds(userIds: string[], scope: PlatformTenantScope = {}): Promise<PlatformAuthStoredUser[]> {
    const ids = [...new Set(userIds.map((id) => id.trim()).filter(Boolean))];
    if (!ids.length) return [];
    const tenant = platformTenantScope(scope);
    const result = await queryPostgresTenant(
      this.pool,
      scope,
      `select ${PLATFORM_AUTH_USER_SELECT}
       from platform_auth_users users
       where users.organization_id = $1 and users.user_id = any($2::text[])`,
      [tenant.organizationId, ids]
    );
    return result.rows.map((row) => this.mapUser(row));
  }

  async getUser(userId: string, scope: PlatformTenantScope = {}): Promise<PlatformAuthStoredUser | null> {
    const tenant = platformTenantScope(scope);
    const result = await queryPostgresTenant(
      this.pool,
      scope,
      `select ${PLATFORM_AUTH_USER_SELECT}
       from platform_auth_users users
       where users.organization_id = $1 and users.user_id = $2`,
      [tenant.organizationId, userId]
    );
    return result.rows[0] ? this.mapUser(result.rows[0]) : null;
  }

  async findUser(login: string, scope: PlatformTenantScope = {}): Promise<PlatformAuthStoredUser | null> {
    const normalized = normalizeId(login);
    const tenant = platformTenantScope(scope);
    const result = await queryPostgresTenant(
      this.pool,
      scope,
      `select ${PLATFORM_AUTH_USER_SELECT}
       from platform_auth_users users
       where users.organization_id = $1
         and users.default_space_id = $2
         and (users.username_normalized = $3 or users.email_normalized = $3)
       limit 1`,
      [tenant.organizationId, tenant.spaceId, normalized]
    );
    return result.rows[0] ? this.mapUser(result.rows[0]) : null;
  }

  async findUserByExternalIdentity(
    sourceId: string,
    subject: string,
    scope: PlatformTenantScope = {}
  ): Promise<PlatformAuthStoredUser | null> {
    const tenant = platformTenantScope(scope);
    const result = await queryPostgresTenant(
      this.pool,
      scope,
      `select ${PLATFORM_AUTH_USER_SELECT}
       from platform_auth_users users
       where users.organization_id = $1 and users.external_identities @> $2::jsonb
       limit 1`,
      [tenant.organizationId, JSON.stringify([{ sourceId, subject }])]
    );
    return result.rows[0] ? this.mapUser(result.rows[0]) : null;
  }

  async createUser(user: PlatformAuthStoredUser): Promise<void> {
    try {
      await this.assertExternalIdentitiesAvailable(user);
      await withPostgresTenantClient(this.pool, userTenantScope(user), async (client) => {
        await client.query("begin");
        try {
          await this.createUserWithClient(client, user);
          await client.query("commit");
        } catch (error) {
          await client.query("rollback");
          throw error;
        }
      });
    } catch (error) {
      if (error instanceof Error && /duplicate key/i.test(error.message)) {
        throw new PlatformAuthError("username or email already exists", 409);
      }
      throw error;
    }
  }

  async commitUserCreation(
    user: PlatformAuthStoredUser,
    event: Omit<Parameters<PlatformAuthRepository["appendEvent"]>[0], "userId" | "organizationId" | "spaceId">
  ): Promise<void> {
    try {
      await this.assertExternalIdentitiesAvailable(user);
      await withPostgresTenantClient(this.pool, userTenantScope(user), async (client, tenant) => {
        await client.query("begin");
        try {
          await this.createUserWithClient(client, user);
          await client.query(
            `insert into platform_auth_events
              (event_type, user_id, actor_user_id, session_id, organization_id, space_id, ip_address, user_agent, payload)
             values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
            [
              event.eventType, user.userId, event.actorUserId ?? null, event.sessionId ?? null,
              tenant.organizationId, tenant.spaceId, event.ipAddress ?? null, event.userAgent ?? null,
              event.payload ?? {}
            ]
          );
          await client.query("commit");
        } catch (error) {
          await client.query("rollback");
          throw error;
        }
      });
    } catch (error) {
      if (error instanceof Error && /duplicate key/i.test(error.message)) {
        throw new PlatformAuthError("username or email already exists", 409);
      }
      throw error;
    }
  }

  async updateUser(user: PlatformAuthStoredUser): Promise<void> {
    try {
      await this.assertExternalIdentitiesAvailable(user, user.userId);
      await withPostgresTenantClient(this.pool, userTenantScope(user), async (client) => {
        await client.query("begin");
        try {
          await this.updateUserWithClient(client, user);
          await client.query("commit");
        } catch (error) {
          await client.query("rollback");
          throw error;
        }
      });
    } catch (error) {
      if (error instanceof Error && /duplicate key/i.test(error.message)) {
        throw new PlatformAuthError("email already exists", 409);
      }
      throw error;
    }
  }

  async commitUserSecurityMutation(
    user: PlatformAuthStoredUser,
    sessionRevocation: { reason: string; exceptSessionId?: string } | undefined,
    event: Omit<Parameters<PlatformAuthRepository["appendEvent"]>[0], "userId" | "organizationId" | "spaceId">,
    expectedUpdatedAt?: string
  ): Promise<number> {
    try {
      await this.assertExternalIdentitiesAvailable(user, user.userId);
      return await withPostgresTenantClient(this.pool, userTenantScope(user), async (client, tenant) => {
        await client.query("begin");
        try {
          await this.updateUserWithClient(client, user, expectedUpdatedAt);
          let revokedSessions = 0;
          if (sessionRevocation) {
            const values: unknown[] = [
              user.userId,
              sessionRevocation.reason,
              tenant.organizationId,
              tenant.spaceId
            ];
            const exceptClause = sessionRevocation.exceptSessionId
              ? ` and session_id <> $${values.push(sessionRevocation.exceptSessionId)}`
              : "";
            const result = await client.query(
              `update platform_auth_sessions
               set revoked_at = now(), revoked_reason = $2
               where user_id = $1
                 and organization_id = $3
                 and space_id = $4
                 and revoked_at is null${exceptClause}`,
              values
            );
            revokedSessions = result.rowCount ?? 0;
          }
          await client.query(
            `insert into platform_auth_events
              (event_type, user_id, actor_user_id, session_id, organization_id, space_id, ip_address, user_agent, payload)
             values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
            [
              event.eventType,
              user.userId,
              event.actorUserId ?? null,
              event.sessionId ?? null,
              tenant.organizationId,
              tenant.spaceId,
              event.ipAddress ?? null,
              event.userAgent ?? null,
              { ...event.payload, revokedSessions }
            ]
          );
          await client.query("commit");
          return revokedSessions;
        } catch (error) {
          await client.query("rollback");
          throw error;
        }
      });
    } catch (error) {
      if (error instanceof Error && /duplicate key/i.test(error.message)) {
        throw new PlatformAuthError("email already exists", 409);
      }
      throw error;
    }
  }

  async commitUserDeletion(
    user: PlatformAuthStoredUser,
    event: Omit<Parameters<PlatformAuthRepository["appendEvent"]>[0], "userId" | "organizationId" | "spaceId">,
    expectedUpdatedAt?: string
  ): Promise<number> {
    return await withPostgresTenantClient(this.pool, userTenantScope(user), async (client, tenant) => {
      await client.query("begin isolation level read committed");
      try {
        const sessionCount = await client.query<{ count: number }>(
          `select count(*)::int as count
           from platform_auth_sessions
           where user_id = $1
             and organization_id = $2
             and space_id = $3
             and revoked_at is null
             and expires_at > now()`,
          [user.userId, tenant.organizationId, tenant.spaceId]
        );
        const revokedSessions = Number(sessionCount.rows[0]?.count ?? 0);
        const deleted = await client.query(
          DELETE_MANAGED_USER + (expectedUpdatedAt === undefined ? "" : " and updated_at = $4::timestamptz"),
          [user.userId, tenant.organizationId, tenant.spaceId, ...(expectedUpdatedAt === undefined ? [] : [expectedUpdatedAt])]
        );
        if (!deleted.rowCount) throw new PlatformAuthError(
          expectedUpdatedAt === undefined ? "user not found" : "user changed since it was loaded; refresh before saving",
          expectedUpdatedAt === undefined ? 404 : 409
        );
        await client.query(
          `insert into platform_auth_events
            (event_type, user_id, actor_user_id, session_id, organization_id, space_id, ip_address, user_agent, payload)
           values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
          [
            event.eventType,
            user.userId,
            event.actorUserId ?? null,
            event.sessionId ?? null,
            tenant.organizationId,
            tenant.spaceId,
            event.ipAddress ?? null,
            event.userAgent ?? null,
            { ...event.payload, revokedSessions }
          ]
        );
        await client.query("commit");
        return revokedSessions;
      } catch (error) {
        await client.query("rollback");
        throw stripeAccountDeletionError(error);
      }
    });
  }

  async deleteUser(userId: string, scope: PlatformTenantScope = {}): Promise<void> {
    const tenant = platformTenantScope(scope);
    try {
      const result = await queryPostgresTenant(
        this.pool,
        tenant,
        DELETE_MANAGED_USER,
        [userId, tenant.organizationId, tenant.spaceId]
      );
      if (!result.rowCount) throw new PlatformAuthError("user not found", 404);
    } catch (error) {
      throw stripeAccountDeletionError(error);
    }
  }

  async listIdentitySources(): Promise<PlatformAuthStoredIdentitySource[]> {
    const result = await this.pool.query("select * from platform_auth_identity_sources order by display_name");
    return result.rows.map((row) => this.mapIdentitySource(row));
  }

  async listIdentitySourceDirectory(
    scope: PlatformTenantScope = {},
    options: { cursorName?: string; cursorSourceId?: string; limit: number }
  ): Promise<PlatformAuthStoredIdentitySource[]> {
    const tenant = platformTenantScope(scope);
    const cursor = options.cursorName && options.cursorSourceId
      ? "and (name, source_id) > ($3, $4)"
      : "";
    const values: unknown[] = [tenant.organizationId, tenant.spaceId];
    if (cursor) values.push(options.cursorName, options.cursorSourceId);
    values.push(options.limit);
    const result = await queryPostgresTenant(
      this.pool,
      scope,
      `select *
       from platform_auth_identity_sources
       where (source_type = 'internal' or (organization_id = $1 and default_space_id = $2))
       ${cursor}
       order by name asc, source_id asc
       limit $${values.length}`,
      values
    );
    return result.rows.map((row) => this.mapIdentitySource(row));
  }

  async countIdentitySources(scope: PlatformTenantScope = {}) {
    const tenant = platformTenantScope(scope);
    const result = await queryPostgresTenant(
      this.pool,
      scope,
      `select
         count(*) filter (where status = 'active')::int as active,
         count(*) filter (where status = 'disabled')::int as disabled,
         count(*) filter (where source_type <> 'internal')::int as external,
         count(*) filter (where login_enabled)::int as login_enabled,
         count(*)::int as total
       from platform_auth_identity_sources
       where (source_type = 'internal' or (organization_id = $1 and default_space_id = $2))`,
      [tenant.organizationId, tenant.spaceId]
    );
    const row = result.rows[0] ?? {};
    return {
      active: Number(row.active ?? 0),
      disabled: Number(row.disabled ?? 0),
      external: Number(row.external ?? 0),
      loginEnabled: Number(row.login_enabled ?? 0),
      total: Number(row.total ?? 0)
    };
  }

  async getIdentitySource(sourceIdOrRealm: string, scope: PlatformTenantScope): Promise<PlatformAuthStoredIdentitySource | null> {
    const normalized = normalizeId(sourceIdOrRealm);
    const tenant = platformTenantScope(scope);
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select * from platform_auth_identity_sources
       where organization_id = $1 and default_space_id = $2
         and (source_id = $3 or realm_id = $4 or lower(name) = $4)
       limit 1`,
      [tenant.organizationId, tenant.spaceId, sourceIdOrRealm, normalized]
    );
    return result.rows[0] ? this.mapIdentitySource(result.rows[0]) : null;
  }

  async createIdentitySource(source: PlatformAuthStoredIdentitySource): Promise<void> {
    try {
      await queryPostgresTenant(
        this.pool,
        { organizationId: source.organizationId, spaceId: source.defaultSpaceId },
        `insert into platform_auth_identity_sources
          (source_id, realm_id, name, display_name, description, source_type, status,
           authentication_mode, user_provisioning, group_provisioning, managed_in_platform,
           login_enabled, issuer, metadata, organization_id, default_space_id, created_at, updated_at)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14::jsonb, $15, $16, $17, $18)`,
        [
          source.sourceId,
          source.realmId,
          source.name,
          source.displayName,
          source.description ?? null,
          source.type,
          source.status,
          source.authenticationMode,
          source.userProvisioning,
          source.groupProvisioning,
          source.managedInPlatform,
          source.loginEnabled,
          source.issuer ?? null,
          JSON.stringify(identitySourceMetadata(source)),
          source.organizationId || DEFAULT_PLATFORM_ORGANIZATION_ID,
          source.defaultSpaceId || DEFAULT_PLATFORM_SPACE_ID,
          source.createdAt,
          source.updatedAt
        ]
      );
    } catch (error) {
      if (error instanceof Error && /duplicate key/i.test(error.message)) {
        throw new PlatformAuthError("identity source already exists", 409);
      }
      throw error;
    }
  }

  async updateIdentitySource(source: PlatformAuthStoredIdentitySource): Promise<void> {
    const result = await queryPostgresTenant(
      this.pool,
      { organizationId: source.organizationId, spaceId: source.defaultSpaceId },
      `update platform_auth_identity_sources
       set display_name = $2,
           description = $3,
           source_type = $4,
           status = $5,
           authentication_mode = $6,
           user_provisioning = $7,
           group_provisioning = $8,
           managed_in_platform = $9,
           login_enabled = $10,
           issuer = $11,
           metadata = $12::jsonb,
           updated_at = $15
       where source_id = $1 and organization_id = $13 and default_space_id = $14`,
      [
        source.sourceId,
        source.displayName,
        source.description ?? null,
        source.type,
        source.status,
        source.authenticationMode,
        source.userProvisioning,
        source.groupProvisioning,
        source.managedInPlatform,
        source.loginEnabled,
        source.issuer ?? null,
        JSON.stringify(identitySourceMetadata(source)),
        source.organizationId || DEFAULT_PLATFORM_ORGANIZATION_ID,
        source.defaultSpaceId || DEFAULT_PLATFORM_SPACE_ID,
        source.updatedAt
      ]
    );
    if (!result.rowCount) throw new PlatformAuthError("identity source not found", 404);
  }

  async deleteIdentitySource(sourceId: string, scope: PlatformTenantScope = {}): Promise<void> {
    const result = await queryPostgresTenant(
      this.pool,
      scope,
      "delete from platform_auth_identity_sources where source_id = $1",
      [sourceId]
    );
    if (!result.rowCount) throw new PlatformAuthError("identity source not found", 404);
  }

  async commitIdentitySourceLifecycle(
    source: PlatformAuthStoredIdentitySource,
    operation: "create" | "update" | "delete",
    event: Omit<Parameters<PlatformAuthRepository["appendEvent"]>[0], "userId" | "organizationId" | "spaceId">,
    expectedUpdatedAt?: string
  ): Promise<void> {
    const scope = { organizationId: source.organizationId, spaceId: source.defaultSpaceId };
    try {
      await withPostgresTenantClient(this.pool, scope, async (client, tenant) => {
        await client.query("begin");
        try {
          let mutation;
          if (operation === "create") {
            mutation = await client.query(
              `insert into platform_auth_identity_sources
                (source_id, realm_id, name, display_name, description, source_type, status,
                 authentication_mode, user_provisioning, group_provisioning, managed_in_platform,
                 login_enabled, issuer, metadata, organization_id, default_space_id, created_at, updated_at)
               values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14::jsonb, $15, $16, $17, $18)`,
              [
                source.sourceId, source.realmId, source.name, source.displayName, source.description ?? null,
                source.type, source.status, source.authenticationMode, source.userProvisioning,
                source.groupProvisioning, source.managedInPlatform, source.loginEnabled, source.issuer ?? null,
                JSON.stringify(identitySourceMetadata(source)), tenant.organizationId, tenant.spaceId,
                source.createdAt, source.updatedAt
              ]
            );
          } else if (operation === "update") {
            mutation = await client.query(
              `update platform_auth_identity_sources
               set display_name = $2, description = $3, source_type = $4, status = $5,
                   authentication_mode = $6, user_provisioning = $7, group_provisioning = $8,
                   managed_in_platform = $9, login_enabled = $10, issuer = $11, metadata = $12::jsonb,
                   updated_at = $13
               where source_id = $1 and organization_id = $14 and default_space_id = $15${expectedUpdatedAt === undefined ? "" : " and updated_at = $16::timestamptz"}`,
              [
                source.sourceId, source.displayName, source.description ?? null, source.type, source.status,
                source.authenticationMode, source.userProvisioning, source.groupProvisioning,
                source.managedInPlatform, source.loginEnabled, source.issuer ?? null,
                JSON.stringify(identitySourceMetadata(source)), source.updatedAt, tenant.organizationId,
                tenant.spaceId,
                ...(expectedUpdatedAt === undefined ? [] : [expectedUpdatedAt])
              ]
            );
          } else {
            mutation = await client.query(
              `delete from platform_auth_identity_sources
               where source_id = $1 and organization_id = $2 and default_space_id = $3${expectedUpdatedAt === undefined ? "" : " and updated_at = $4::timestamptz"}`,
              [source.sourceId, tenant.organizationId, tenant.spaceId, ...(expectedUpdatedAt === undefined ? [] : [expectedUpdatedAt])]
            );
          }
          if (operation !== "create" && !mutation.rowCount) {
            throw new PlatformAuthError(
              expectedUpdatedAt === undefined ? "identity source not found" : "identity source changed since it was loaded; refresh before saving",
              expectedUpdatedAt === undefined ? 404 : 409
            );
          }
          await client.query(
            `insert into platform_auth_events
              (event_type, user_id, actor_user_id, session_id, organization_id, space_id, ip_address, user_agent, payload)
             values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
            [
              event.eventType, source.sourceId, event.actorUserId ?? null, event.sessionId ?? null,
              tenant.organizationId, tenant.spaceId, event.ipAddress ?? null, event.userAgent ?? null,
              event.payload ?? {}
            ]
          );
          await client.query("commit");
        } catch (error) {
          await client.query("rollback");
          throw error;
        }
      });
    } catch (error) {
      if (operation === "create" && error instanceof Error && /duplicate key/i.test(error.message)) {
        throw new PlatformAuthError("identity source already exists", 409);
      }
      throw error;
    }
  }

  async countActiveApiKeys(scope: PlatformTenantScope = {}): Promise<number> {
    const tenant = platformTenantScope(scope);
    const result = await queryPostgresTenant(
      this.pool,
      scope,
      `select count(*)::int as count
       from platform_auth_api_keys
       where organization_id = $1
         and space_id = $2
         and status = 'active'
         and (expires_at is null or expires_at > now())`,
      [tenant.organizationId, tenant.spaceId]
    );
    return Number(result.rows[0]?.count ?? 0);
  }

  async listServiceAccounts(scope: PlatformTenantScope = {}): Promise<PlatformAuthStoredServiceAccount[]> {
    const tenant = platformTenantScope(scope);
    const result = await queryPostgresTenant(
      this.pool,
      scope,
      `select *
       from platform_auth_service_accounts
       where organization_id = $1 and default_space_id = $2
       order by name asc, service_account_id asc`,
      [tenant.organizationId, tenant.spaceId]
    );
    return result.rows.map((row) => this.mapServiceAccount(row));
  }

  async listServiceAccountDirectory(
    scope: PlatformTenantScope = {},
    options: { cursorName?: string; cursorServiceAccountId?: string; limit: number }
  ): Promise<PlatformAuthStoredServiceAccount[]> {
    const tenant = platformTenantScope(scope);
    const cursor = options.cursorName && options.cursorServiceAccountId
      ? "and (name, service_account_id) > ($3, $4)"
      : "";
    const values: unknown[] = [tenant.organizationId, tenant.spaceId];
    if (cursor) values.push(options.cursorName, options.cursorServiceAccountId);
    values.push(options.limit);
    const result = await queryPostgresTenant(
      this.pool,
      scope,
      `select *
       from platform_auth_service_accounts
       where organization_id = $1 and default_space_id = $2
       ${cursor}
       order by name asc, service_account_id asc
       limit $${values.length}`,
      values
    );
    return result.rows.map((row) => this.mapServiceAccount(row));
  }

  async countServiceAccounts(scope: PlatformTenantScope = {}) {
    const tenant = platformTenantScope(scope);
    const result = await queryPostgresTenant(
      this.pool,
      scope,
      `select
         count(*) filter (where status = 'active')::int as active,
         count(*) filter (where status = 'disabled')::int as disabled,
         count(*)::int as total
       from platform_auth_service_accounts
       where organization_id = $1 and default_space_id = $2`,
      [tenant.organizationId, tenant.spaceId]
    );
    const row = result.rows[0] ?? {};
    return {
      active: Number(row.active ?? 0),
      disabled: Number(row.disabled ?? 0),
      total: Number(row.total ?? 0)
    };
  }

  async getServiceAccount(serviceAccountId: string, scope: PlatformTenantScope = {}): Promise<PlatformAuthStoredServiceAccount | null> {
    const result = await queryPostgresTenant(
      this.pool,
      scope,
      `select * from platform_auth_service_accounts
       where service_account_id = $1 or name_normalized = $2
       limit 1`,
      [serviceAccountId, normalizeId(serviceAccountId)]
    );
    return result.rows[0] ? this.mapServiceAccount(result.rows[0]) : null;
  }

  async getServiceAccountByUserId(userId: string, scope: PlatformTenantScope = {}): Promise<PlatformAuthStoredServiceAccount | null> {
    const tenant = platformTenantScope(scope);
    const result = await queryPostgresTenant(
      this.pool,
      scope,
      `select * from platform_auth_service_accounts
       where organization_id = $1 and default_space_id = $2 and user_id = $3
       limit 1`,
      [tenant.organizationId, tenant.spaceId, userId]
    );
    return result.rows[0] ? this.mapServiceAccount(result.rows[0]) : null;
  }

  async createServiceAccount(account: PlatformAuthStoredServiceAccount): Promise<void> {
    try {
      await queryPostgresTenant(
        this.pool,
        serviceAccountTenantScope(account),
        `insert into platform_auth_service_accounts
          (service_account_id, user_id, name, name_normalized, display_name, description,
           status, organization_id, default_space_id, created_by, created_at, updated_at, disabled_at)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
        [
          account.serviceAccountId,
          account.userId,
          account.name,
          account.nameNormalized,
          account.displayName,
          account.description ?? null,
          account.status,
          account.organizationId || DEFAULT_PLATFORM_ORGANIZATION_ID,
          account.defaultSpaceId || DEFAULT_PLATFORM_SPACE_ID,
          account.createdBy ?? null,
          account.createdAt,
          account.updatedAt,
          account.disabledAt ?? null
        ]
      );
    } catch (error) {
      if (error instanceof Error && /duplicate key/i.test(error.message)) {
        throw new PlatformAuthError("service account already exists", 409);
      }
      throw error;
    }
  }

  async updateServiceAccount(account: PlatformAuthStoredServiceAccount): Promise<void> {
    const result = await queryPostgresTenant(
      this.pool,
      serviceAccountTenantScope(account),
      `update platform_auth_service_accounts
       set display_name = $2,
           description = $3,
           status = $4,
           updated_at = $5,
           disabled_at = $6
       where service_account_id = $1`,
      [
        account.serviceAccountId,
        account.displayName,
        account.description ?? null,
        account.status,
        account.updatedAt,
        account.disabledAt ?? null
      ]
    );
    if (!result.rowCount) throw new PlatformAuthError("service account not found", 404);
  }

  async commitServiceAccountLifecycle(
    account: PlatformAuthStoredServiceAccount,
    user: PlatformAuthStoredUser,
    operation: "create" | "update",
    event: Omit<Parameters<PlatformAuthRepository["appendEvent"]>[0], "userId" | "organizationId" | "spaceId">,
    expectedUpdatedAt?: string,
    expectedUserUpdatedAt?: string
  ): Promise<void> {
    try {
      await this.assertExternalIdentitiesAvailable(user, operation === "update" ? user.userId : undefined);
      await withPostgresTenantClient(this.pool, serviceAccountTenantScope(account), async (client, tenant) => {
        await client.query("begin");
        try {
          if (operation === "create") {
            await this.createUserWithClient(client, user);
            await client.query(
              `insert into platform_auth_service_accounts
                (service_account_id, user_id, name, name_normalized, display_name, description,
                 status, organization_id, default_space_id, created_by, created_at, updated_at, disabled_at)
               values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
              [
                account.serviceAccountId, account.userId, account.name, account.nameNormalized,
                account.displayName, account.description ?? null, account.status, tenant.organizationId,
                tenant.spaceId, account.createdBy ?? null, account.createdAt, account.updatedAt,
                account.disabledAt ?? null
              ]
            );
          } else {
            await this.updateUserWithClient(client, user, expectedUserUpdatedAt);
            const updated = await client.query(
              `update platform_auth_service_accounts
               set display_name = $2, description = $3, status = $4, updated_at = $5, disabled_at = $6
               where service_account_id = $1 and organization_id = $7 and default_space_id = $8${expectedUpdatedAt === undefined ? "" : " and updated_at = $9::timestamptz"}`,
              [
                account.serviceAccountId, account.displayName, account.description ?? null, account.status,
                account.updatedAt, account.disabledAt ?? null, tenant.organizationId, tenant.spaceId,
                ...(expectedUpdatedAt === undefined ? [] : [expectedUpdatedAt])
              ]
            );
            if (!updated.rowCount) throw new PlatformAuthError(
              expectedUpdatedAt === undefined ? "service account not found" : "service account changed since it was loaded; refresh before saving",
              expectedUpdatedAt === undefined ? 404 : 409
            );
          }
          await client.query(
            `insert into platform_auth_events
              (event_type, user_id, actor_user_id, session_id, organization_id, space_id, ip_address, user_agent, payload)
             values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
            [
              event.eventType, user.userId, event.actorUserId ?? null, event.sessionId ?? null,
              tenant.organizationId, tenant.spaceId, event.ipAddress ?? null, event.userAgent ?? null,
              event.payload ?? {}
            ]
          );
          await client.query("commit");
        } catch (error) {
          await client.query("rollback");
          throw error;
        }
      });
    } catch (error) {
      if (error instanceof Error && /duplicate key/i.test(error.message)) {
        throw new PlatformAuthError(
          operation === "create" ? "service account already exists" : "email already exists",
          409
        );
      }
      throw error;
    }
  }

  async deleteServiceAccount(serviceAccountId: string, scope: PlatformTenantScope = {}): Promise<void> {
    const result = await queryPostgresTenant(
      this.pool,
      scope,
      "delete from platform_auth_service_accounts where service_account_id = $1",
      [serviceAccountId]
    );
    if (!result.rowCount) throw new PlatformAuthError("service account not found", 404);
  }

  async commitServiceAccountDeletion(
    account: PlatformAuthStoredServiceAccount,
    user: PlatformAuthStoredUser,
    event: Omit<Parameters<PlatformAuthRepository["appendEvent"]>[0], "userId" | "organizationId" | "spaceId">,
    expectedUpdatedAt?: string,
    expectedUserUpdatedAt?: string
  ): Promise<number> {
    return await withPostgresTenantClient(this.pool, serviceAccountTenantScope(account), async (client, tenant) => {
      await client.query("begin isolation level read committed");
      try {
        const locked = await client.query(
          `select 1 from platform_auth_service_accounts
           where service_account_id = $1 and organization_id = $2 and default_space_id = $3
             and user_id = $4 and updated_at = $5::timestamptz
           for update`,
          [account.serviceAccountId, tenant.organizationId, tenant.spaceId, user.userId, expectedUpdatedAt ?? account.updatedAt]
        );
        if (!locked.rowCount) throw new PlatformAuthError("service account changed since it was loaded; refresh before saving", 409);
        const countResult = await client.query<{ count: number }>(
          `select count(*)::int as count
           from platform_auth_api_keys
           where organization_id = $1 and space_id = $2 and service_account_id = $3`,
          [tenant.organizationId, tenant.spaceId, account.serviceAccountId]
        );
        const apiKeyCount = Number(countResult.rows[0]?.count ?? 0);
        const deleted = await client.query(
          `delete from platform_auth_users
           where user_id = $1 and organization_id = $2${expectedUserUpdatedAt === undefined ? "" : " and updated_at = $3::timestamptz"}`,
          [user.userId, tenant.organizationId, ...(expectedUserUpdatedAt === undefined ? [] : [expectedUserUpdatedAt])]
        );
        if (!deleted.rowCount) throw new PlatformAuthError(
          expectedUserUpdatedAt === undefined ? "service account user not found" : "service account user changed since it was loaded; refresh before saving",
          expectedUserUpdatedAt === undefined ? 404 : 409
        );
        await client.query(
          `insert into platform_auth_events
            (event_type, user_id, actor_user_id, session_id, organization_id, space_id, ip_address, user_agent, payload)
           values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
          [
            event.eventType, user.userId, event.actorUserId ?? null, event.sessionId ?? null,
            tenant.organizationId, tenant.spaceId, event.ipAddress ?? null, event.userAgent ?? null,
            { ...event.payload, apiKeyCount }
          ]
        );
        await client.query("commit");
        return apiKeyCount;
      } catch (error) {
        await client.query("rollback");
        throw stripeAccountDeletionError(error);
      }
    });
  }

  async listApiKeys(serviceAccountId: string, scope: PlatformTenantScope = {}): Promise<PlatformAuthStoredApiKey[]> {
    const tenant = platformTenantScope(scope);
    const result = await queryPostgresTenant(
      this.pool,
      scope,
      `select *
       from platform_auth_api_keys
       where organization_id = $1
         and space_id = $2
         and service_account_id = $3
       order by created_at desc`,
      [tenant.organizationId, tenant.spaceId, serviceAccountId]
    );
    return result.rows.map((row) => this.mapApiKey(row));
  }

  async listApiKeyDirectory(
    serviceAccountId: string,
    scope: PlatformTenantScope = {},
    options: { cursorCreatedAt?: string; cursorApiKeyId?: string; limit: number }
  ): Promise<PlatformAuthStoredApiKey[]> {
    const tenant = platformTenantScope(scope);
    const cursor = options.cursorCreatedAt && options.cursorApiKeyId
      ? "and (created_at, api_key_id) < ($4::timestamptz, $5)"
      : "";
    const values: unknown[] = [tenant.organizationId, tenant.spaceId, serviceAccountId];
    if (cursor) values.push(options.cursorCreatedAt, options.cursorApiKeyId);
    values.push(options.limit);
    const result = await queryPostgresTenant(
      this.pool,
      scope,
      `select *
       from platform_auth_api_keys
       where organization_id = $1 and space_id = $2 and service_account_id = $3
       ${cursor}
       order by created_at desc, api_key_id desc
       limit $${values.length}`,
      values
    );
    return result.rows.map((row) => this.mapApiKey(row));
  }

  async countApiKeys(scope: PlatformTenantScope = {}, serviceAccountId?: string) {
    const tenant = platformTenantScope(scope);
    const values: unknown[] = [tenant.organizationId, tenant.spaceId];
    const accountFilter = serviceAccountId ? "and service_account_id = $3" : "";
    if (serviceAccountId) values.push(serviceAccountId);
    const result = await queryPostgresTenant(
      this.pool,
      scope,
      `select
         count(*) filter (where status = 'active' and (expires_at is null or expires_at > now()))::int as active,
         count(*) filter (where status = 'active' and expires_at is not null and expires_at <= now())::int as expired,
         count(*) filter (where status = 'revoked')::int as revoked,
         count(*)::int as total
       from platform_auth_api_keys
       where organization_id = $1 and space_id = $2
       ${accountFilter}`,
      values
    );
    const row = result.rows[0] ?? {};
    return {
      active: Number(row.active ?? 0),
      expired: Number(row.expired ?? 0),
      revoked: Number(row.revoked ?? 0),
      total: Number(row.total ?? 0)
    };
  }

  async getApiKey(apiKeyId: string, scope: PlatformTenantScope = {}): Promise<PlatformAuthStoredApiKey | null> {
    const tenant = platformTenantScope(scope);
    const result = await queryPostgresTenant(
      this.pool,
      scope,
      "select * from platform_auth_api_keys where organization_id = $1 and space_id = $2 and api_key_id = $3 limit 1",
      [tenant.organizationId, tenant.spaceId, apiKeyId]
    );
    return result.rows[0] ? this.mapApiKey(result.rows[0]) : null;
  }

  async createApiKey(apiKey: PlatformAuthStoredApiKey): Promise<void> {
    await queryPostgresTenant(
      this.pool,
      apiKeyTenantScope(apiKey),
      `insert into platform_auth_api_keys
        (api_key_id, service_account_id, user_id, name, token_hash, token_prefix,
         status, organization_id, space_id, created_by, created_at, updated_at, expires_at,
         last_used_at, revoked_at, revoked_by, revoked_reason)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)`,
      [
        apiKey.apiKeyId,
        apiKey.serviceAccountId,
        apiKey.userId,
        apiKey.name,
        apiKey.tokenHash,
        apiKey.tokenPrefix,
        apiKey.status,
        apiKey.organizationId || DEFAULT_PLATFORM_ORGANIZATION_ID,
        apiKey.spaceId || DEFAULT_PLATFORM_SPACE_ID,
        apiKey.createdBy ?? null,
        apiKey.createdAt,
        apiKey.updatedAt,
        apiKey.expiresAt ?? null,
        apiKey.lastUsedAt ?? null,
        apiKey.revokedAt ?? null,
        apiKey.revokedBy ?? null,
        apiKey.revokedReason ?? null
      ]
    );
  }

  async commitApiKeyLifecycle(
    apiKey: PlatformAuthStoredApiKey,
    operation: "create" | "revoke",
    event: Omit<Parameters<PlatformAuthRepository["appendEvent"]>[0], "userId" | "organizationId" | "spaceId">,
    expectedUpdatedAt?: string
  ): Promise<void> {
    try {
      await withPostgresTenantClient(this.pool, apiKeyTenantScope(apiKey), async (client, tenant) => {
        await client.query("begin");
        try {
          if (operation === "create") {
            await client.query(
              `insert into platform_auth_api_keys
                (api_key_id, service_account_id, user_id, name, token_hash, token_prefix,
                 status, organization_id, space_id, created_by, created_at, updated_at, expires_at,
                 last_used_at, revoked_at, revoked_by, revoked_reason)
               values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)`,
              [
                apiKey.apiKeyId, apiKey.serviceAccountId, apiKey.userId, apiKey.name, apiKey.tokenHash,
                apiKey.tokenPrefix, apiKey.status, tenant.organizationId, tenant.spaceId,
                apiKey.createdBy ?? null, apiKey.createdAt, apiKey.updatedAt, apiKey.expiresAt ?? null,
                apiKey.lastUsedAt ?? null, apiKey.revokedAt ?? null, apiKey.revokedBy ?? null,
                apiKey.revokedReason ?? null
              ]
            );
          } else {
            const result = await client.query(
              `update platform_auth_api_keys
               set status = 'revoked', updated_at = $2, revoked_at = $3, revoked_by = $4, revoked_reason = $5
               where api_key_id = $1 and organization_id = $6 and space_id = $7 and status <> 'revoked'${expectedUpdatedAt === undefined ? "" : " and updated_at = $8::timestamptz"}`,
              [
                apiKey.apiKeyId, apiKey.updatedAt, apiKey.revokedAt ?? null, apiKey.revokedBy ?? null,
                apiKey.revokedReason ?? null, tenant.organizationId, tenant.spaceId,
                ...(expectedUpdatedAt === undefined ? [] : [expectedUpdatedAt])
              ]
            );
            if (!result.rowCount) throw new PlatformAuthError(
              expectedUpdatedAt === undefined ? "api key is already revoked" : "api key changed since it was loaded; refresh before saving",
              409
            );
          }
          await client.query(
            `insert into platform_auth_events
              (event_type, user_id, actor_user_id, session_id, organization_id, space_id, ip_address, user_agent, payload)
             values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
            [
              event.eventType, apiKey.userId, event.actorUserId ?? null, event.sessionId ?? null,
              tenant.organizationId, tenant.spaceId, event.ipAddress ?? null, event.userAgent ?? null,
              event.payload ?? {}
            ]
          );
          await client.query("commit");
        } catch (error) {
          await client.query("rollback");
          throw error;
        }
      });
    } catch (error) {
      if (operation === "create" && error instanceof Error && /duplicate key/i.test(error.message)) {
        throw new PlatformAuthError("api key already exists", 409);
      }
      throw error;
    }
  }

  async deleteUncommittedApiKey(apiKeyId: string, scope: PlatformTenantScope = {}): Promise<void> {
    await queryPostgresTenant(
      this.pool,
      scope,
      "delete from platform_auth_api_keys where api_key_id = $1",
      [apiKeyId]
    );
  }

  async restoreApiKey(apiKey: PlatformAuthStoredApiKey): Promise<void> {
    await queryPostgresTenant(
      this.pool,
      apiKeyTenantScope(apiKey),
      `update platform_auth_api_keys
       set status = $2,
           updated_at = $3,
           last_used_at = $4,
           revoked_at = $5,
           revoked_by = $6,
           revoked_reason = $7
       where api_key_id = $1`,
      [
        apiKey.apiKeyId,
        apiKey.status,
        apiKey.updatedAt,
        apiKey.lastUsedAt ?? null,
        apiKey.revokedAt ?? null,
        apiKey.revokedBy ?? null,
        apiKey.revokedReason ?? null
      ]
    );
  }

  async updateApiKeyLastUsed(apiKeyId: string, at: string, scope: PlatformTenantScope = {}): Promise<void> {
    const tenant = platformTenantScope(scope);
    await queryPostgresTenant(
      this.pool,
      tenant,
      `update platform_auth_api_keys
       set last_used_at = greatest(coalesce(last_used_at, '-infinity'::timestamptz), $2::timestamptz)
       where api_key_id = $1
         and organization_id = $3
         and space_id = $4
         and (last_used_at is null or last_used_at <= $2::timestamptz - interval '5 minutes')`,
      [apiKeyId, at, tenant.organizationId, tenant.spaceId]
    );
  }

  async revokeApiKey(apiKeyId: string, revokedBy: string, reason: string, scope: PlatformTenantScope = {}): Promise<boolean> {
    const result = await queryPostgresTenant(
      this.pool,
      scope,
      `update platform_auth_api_keys
       set status = 'revoked',
           revoked_at = coalesce(revoked_at, now()),
           revoked_by = coalesce(revoked_by, $2),
           revoked_reason = coalesce(revoked_reason, $3),
           updated_at = now()
       where api_key_id = $1 and status <> 'revoked'`,
      [apiKeyId, revokedBy, reason]
    );
    return Boolean(result.rowCount);
  }

  async listGroups(scope: PlatformTenantScope = {}): Promise<PlatformAuthStoredGroup[]> {
    const tenant = platformTenantScope(scope);
    const result = await queryPostgresTenant(
      this.pool,
      scope,
      `select *
       from platform_auth_groups
       where organization_id = $1
       order by name asc, group_id asc`,
      [tenant.organizationId]
    );
    return result.rows.map((row) => this.mapGroup(row));
  }

  async listProjectPrincipalDirectory(
    scope: PlatformTenantScope = {},
    options: PlatformAuthProjectPrincipalDirectoryOptions
  ): Promise<PlatformAuthProjectPrincipalRecord[]> {
    const tenant = platformTenantScope(scope);
    const values: unknown[] = [tenant.organizationId];
    const where = platformAuthProjectPrincipalWhere(options, values);
    if (
      options.cursorStatusRank !== undefined &&
      options.cursorTypeRank !== undefined &&
      options.cursorDisplayName !== undefined &&
      options.cursorPrincipalId !== undefined
    ) {
      values.push(
        options.cursorStatusRank,
        options.cursorTypeRank,
        options.cursorDisplayName,
        options.cursorPrincipalId
      );
      where.push(`(status_rank, type_rank, lower(display_name), principal_id) >
        ($${values.length - 3}::int, $${values.length - 2}::int, $${values.length - 1}, $${values.length})`);
    }
    values.push(options.limit);
    const result = await queryPostgresTenant<PlatformAuthProjectPrincipalRow>(
      this.pool,
      scope,
      `${PLATFORM_AUTH_PROJECT_PRINCIPALS_CTE}
       select principal_id, principal_type, display_name, status
       from principals
       ${where.length ? `where ${where.join(" and ")}` : ""}
       order by status_rank asc, type_rank asc, lower(display_name) asc, principal_id asc
       limit $${values.length}`,
      values
    );
    return result.rows.map((row) => ({
      principalId: row.principal_id,
      principalType: row.principal_type,
      displayName: row.display_name,
      status: row.status
    }));
  }

  async countProjectPrincipals(
    scope: PlatformTenantScope = {},
    options: Pick<PlatformAuthProjectPrincipalDirectoryOptions, "search" | "principalType" | "status"> = {}
  ): Promise<number> {
    const tenant = platformTenantScope(scope);
    const values: unknown[] = [tenant.organizationId];
    const where = platformAuthProjectPrincipalWhere(options, values);
    const result = await queryPostgresTenant<{ count: number }>(
      this.pool,
      scope,
      `${PLATFORM_AUTH_PROJECT_PRINCIPALS_CTE}
       select count(*)::int as count
       from principals
       ${where.length ? `where ${where.join(" and ")}` : ""}`,
      values
    );
    return Number(result.rows[0]?.count ?? 0);
  }

  async listGroupsByIds(groupIdsOrNames: string[], scope: PlatformTenantScope = {}): Promise<PlatformAuthStoredGroup[]> {
    const normalized = Array.from(new Set(groupIdsOrNames.map(normalizeId).filter(Boolean)));
    if (!normalized.length) return [];
    const tenant = platformTenantScope(scope);
    const result = await queryPostgresTenant(
      this.pool,
      scope,
      `select *
       from platform_auth_groups
       where organization_id = $1
         and (lower(group_id) = any($2::text[]) or lower(name) = any($2::text[]))
       order by name asc, group_id asc`,
      [tenant.organizationId, normalized]
    );
    return result.rows.map((row) => this.mapGroup(row));
  }

  async listGroupDirectory(
    scope: PlatformTenantScope = {},
    options: PlatformAuthGroupDirectoryOptions
  ): Promise<PlatformAuthStoredGroup[]> {
    const tenant = platformTenantScope(scope);
    const values: unknown[] = [tenant.organizationId];
    const where = ["organization_id = $1"];
    if (options.cursorName && options.cursorGroupId) {
      values.push(options.cursorName, options.cursorGroupId);
      where.push(`(name, group_id) > ($${values.length - 1}, $${values.length})`);
    }
    values.push(options.limit);
    const result = await queryPostgresTenant(
      this.pool,
      scope,
      `select *
       from platform_auth_groups
       where ${where.join(" and ")}
       order by name asc, group_id asc
       limit $${values.length}`,
      values
    );
    return result.rows.map((row) => this.mapGroup(row));
  }

  async countGroupsByStatus(scope: PlatformTenantScope = {}) {
    const tenant = platformTenantScope(scope);
    const result = await queryPostgresTenant(
      this.pool,
      scope,
      `select count(*)::int as total,
              count(*) filter (where status = 'active')::int as active,
              count(*) filter (where status = 'disabled')::int as disabled
       from platform_auth_groups
       where organization_id = $1`,
      [tenant.organizationId]
    );
    return {
      active: Number(result.rows[0]?.active ?? 0),
      disabled: Number(result.rows[0]?.disabled ?? 0),
      total: Number(result.rows[0]?.total ?? 0)
    };
  }

  async countGroupsByRealm(realmId: string, scope: PlatformTenantScope = {}): Promise<number> {
    const tenant = platformTenantScope(scope);
    const result = await queryPostgresTenant(
      this.pool,
      scope,
      `select count(*)::int as count
       from platform_auth_groups
       where organization_id = $1 and realm_id = $2`,
      [tenant.organizationId, realmId]
    );
    return Number(result.rows[0]?.count ?? 0);
  }

  async getGroup(groupIdOrName: string, scope: PlatformTenantScope = {}): Promise<PlatformAuthStoredGroup | null> {
    const normalized = normalizeId(groupIdOrName);
    const tenant = platformTenantScope(scope);
    const result = await queryPostgresTenant(
      this.pool,
      scope,
      `select * from platform_auth_groups
       where organization_id = $1 and (group_id = $2 or name_normalized = $3)
       limit 1`,
      [tenant.organizationId, groupIdOrName, normalized]
    );
    return result.rows[0] ? this.mapGroup(result.rows[0]) : null;
  }

  async createGroup(group: PlatformAuthStoredGroup): Promise<void> {
    try {
      await queryPostgresTenant(
        this.pool,
        groupTenantScope(group),
        `insert into platform_auth_groups
          (group_id, name, name_normalized, display_name, description,
           status, roles, permissions, realm_id, organization_id, default_space_id, metadata,
           created_at, updated_at, disabled_at)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb, $13, $14, $15)`,
        [
          group.groupId,
          group.name,
          group.nameNormalized,
          group.displayName,
          group.description ?? null,
          group.status,
          group.roles,
          group.permissions,
          group.realmId || DEFAULT_PLATFORM_AUTH_REALM_ID,
          group.organizationId || DEFAULT_PLATFORM_ORGANIZATION_ID,
          group.defaultSpaceId || DEFAULT_PLATFORM_SPACE_ID,
          JSON.stringify(groupMetadata(group)),
          group.createdAt,
          group.updatedAt,
          group.disabledAt ?? null
        ]
      );
    } catch (error) {
      if (error instanceof Error && /duplicate key/i.test(error.message)) {
        throw new PlatformAuthError("group name already exists", 409);
      }
      throw error;
    }
  }

  async updateGroup(group: PlatformAuthStoredGroup): Promise<void> {
    const result = await queryPostgresTenant(
      this.pool,
      groupTenantScope(group),
      `update platform_auth_groups
       set display_name = $2,
           description = $3,
           status = $4,
           roles = $5,
           permissions = $6,
           realm_id = $7,
           organization_id = $8,
           default_space_id = $9,
           metadata = $10::jsonb,
           updated_at = $11,
           disabled_at = $12
       where group_id = $1`,
      [
        group.groupId,
        group.displayName,
        group.description ?? null,
        group.status,
        group.roles,
        group.permissions,
        group.realmId || DEFAULT_PLATFORM_AUTH_REALM_ID,
        group.organizationId || DEFAULT_PLATFORM_ORGANIZATION_ID,
        group.defaultSpaceId || DEFAULT_PLATFORM_SPACE_ID,
        JSON.stringify(groupMetadata(group)),
        group.updatedAt,
        group.disabledAt ?? null
      ]
    );
    if (!result.rowCount) throw new PlatformAuthError("group not found", 404);
  }

  async deleteGroup(groupId: string, scope: PlatformTenantScope = {}): Promise<void> {
    const result = await queryPostgresTenant(
      this.pool,
      scope,
      "delete from platform_auth_groups where group_id = $1",
      [groupId]
    );
    if (!result.rowCount) throw new PlatformAuthError("group not found", 404);
  }

  async commitGroupLifecycle(
    group: PlatformAuthStoredGroup,
    operation: "create" | "update" | "delete",
    event: Omit<Parameters<PlatformAuthRepository["appendEvent"]>[0], "userId" | "organizationId" | "spaceId">,
    expectedUpdatedAt?: string
  ): Promise<void> {
    try {
      await withPostgresTenantClient(this.pool, groupTenantScope(group), async (client, tenant) => {
        await client.query("begin");
        try {
          let mutation;
          if (operation === "create") {
            mutation = await client.query(
              `insert into platform_auth_groups
                (group_id, name, name_normalized, display_name, description,
                 status, roles, permissions, realm_id, organization_id, default_space_id, metadata,
                 created_at, updated_at, disabled_at)
               values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb, $13, $14, $15)`,
              [
                group.groupId, group.name, group.nameNormalized, group.displayName, group.description ?? null,
                group.status, group.roles, group.permissions, group.realmId || DEFAULT_PLATFORM_AUTH_REALM_ID,
                tenant.organizationId, tenant.spaceId, JSON.stringify(groupMetadata(group)),
                group.createdAt, group.updatedAt, group.disabledAt ?? null
              ]
            );
          } else if (operation === "update") {
            mutation = await client.query(
              `update platform_auth_groups
               set display_name = $2, description = $3, status = $4, roles = $5, permissions = $6,
                   realm_id = $7, default_space_id = $8, metadata = $9::jsonb, updated_at = $10, disabled_at = $11
               where group_id = $1 and organization_id = $12${expectedUpdatedAt === undefined ? "" : " and updated_at = $13::timestamptz"}`,
              [
                group.groupId, group.displayName, group.description ?? null, group.status, group.roles,
                group.permissions, group.realmId || DEFAULT_PLATFORM_AUTH_REALM_ID, tenant.spaceId,
                JSON.stringify(groupMetadata(group)), group.updatedAt, group.disabledAt ?? null, tenant.organizationId,
                ...(expectedUpdatedAt === undefined ? [] : [expectedUpdatedAt])
              ]
            );
          } else {
            mutation = await client.query(
              `delete from platform_auth_groups
               where group_id = $1 and organization_id = $2 and default_space_id = $3${expectedUpdatedAt === undefined ? "" : " and updated_at = $4::timestamptz"}`,
              [group.groupId, tenant.organizationId, tenant.spaceId, ...(expectedUpdatedAt === undefined ? [] : [expectedUpdatedAt])]
            );
          }
          if (operation !== "create" && !mutation.rowCount) {
            throw new PlatformAuthError(
              expectedUpdatedAt === undefined ? "group not found" : "group changed since it was loaded; refresh before saving",
              expectedUpdatedAt === undefined ? 404 : 409
            );
          }
          await client.query(
            `insert into platform_auth_events
              (event_type, user_id, actor_user_id, session_id, organization_id, space_id, ip_address, user_agent, payload)
             values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
            [
              event.eventType, group.groupId, event.actorUserId ?? null, event.sessionId ?? null,
              tenant.organizationId, tenant.spaceId, event.ipAddress ?? null, event.userAgent ?? null,
              event.payload ?? {}
            ]
          );
          await client.query("commit");
        } catch (error) {
          await client.query("rollback");
          throw error;
        }
      });
    } catch (error) {
      if (operation === "create" && error instanceof Error && /duplicate key/i.test(error.message)) {
        throw new PlatformAuthError("group name already exists", 409);
      }
      throw error;
    }
  }

  async recordLogin(userId: string, at: string, scope: PlatformTenantScope = {}): Promise<void> {
    await queryPostgresTenant(
      this.pool,
      scope,
       `update platform_auth_users
        set last_login_at = greatest(coalesce(last_login_at, $2::timestamptz), $2::timestamptz)
       where user_id = $1`,
      [userId, at]
    );
  }

  async createSession(session: PlatformAuthStoredSession): Promise<void> {
    await queryPostgresTenant(
      this.pool,
      sessionTenantScope(session),
      `insert into platform_auth_sessions
        (session_id, user_id, organization_id, space_id, token_hash, issued_at, expires_at, last_seen_at,
         revoked_at, revoked_reason, credential_source, user_agent, ip_address, metadata)
        values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14::jsonb || ${platformAuthUsageLedgerStartSql})`,
      [
        session.sessionId,
        session.userId,
        session.organizationId || DEFAULT_PLATFORM_ORGANIZATION_ID,
        session.spaceId || DEFAULT_PLATFORM_SPACE_ID,
        session.tokenHash,
        session.issuedAt,
        session.expiresAt,
        session.lastSeenAt,
        session.revokedAt ?? null,
        session.revokedReason ?? null,
        session.credentialSource,
        session.userAgent ?? null,
        session.ipAddress ?? null,
        JSON.stringify(platformAuthSessionMetadata(session))
      ]
    );
  }

  async commitLogin(
    session: PlatformAuthStoredSession,
    event: Omit<Parameters<PlatformAuthRepository["appendEvent"]>[0], "userId" | "sessionId" | "organizationId" | "spaceId">
  ): Promise<void> {
    await withPostgresTenantClient(this.pool, sessionTenantScope(session), async (client) => {
      await client.query("begin");
      try {
        await client.query(
          `insert into platform_auth_sessions
            (session_id, user_id, organization_id, space_id, token_hash, issued_at, expires_at, last_seen_at,
             revoked_at, revoked_reason, credential_source, user_agent, ip_address, metadata)
           values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14::jsonb || ${platformAuthUsageLedgerStartSql})`,
          [
            session.sessionId,
            session.userId,
            session.organizationId || DEFAULT_PLATFORM_ORGANIZATION_ID,
            session.spaceId || DEFAULT_PLATFORM_SPACE_ID,
            session.tokenHash,
            session.issuedAt,
            session.expiresAt,
            session.lastSeenAt,
            session.revokedAt ?? null,
            session.revokedReason ?? null,
            session.credentialSource,
            session.userAgent ?? null,
            session.ipAddress ?? null,
            JSON.stringify(platformAuthSessionMetadata(session))
          ]
        );
        await client.query(
          `update platform_auth_users
           set last_login_at = greatest(coalesce(last_login_at, $2::timestamptz), $2::timestamptz)
           where user_id = $1`,
          [session.userId, session.issuedAt]
        );
        await client.query(
          `insert into platform_auth_events
            (event_type, user_id, actor_user_id, session_id, organization_id, space_id, ip_address, user_agent, payload)
           values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
          [
            event.eventType,
            session.userId,
            event.actorUserId ?? null,
            session.sessionId,
            session.organizationId || DEFAULT_PLATFORM_ORGANIZATION_ID,
            session.spaceId || DEFAULT_PLATFORM_SPACE_ID,
            event.ipAddress ?? null,
            event.userAgent ?? null,
            event.payload ?? {}
          ]
        );
        await client.query("commit");
      } catch (error) {
        await client.query("rollback");
        throw error;
      }
    });
  }

  async commitProvisionedLogin(commit: PlatformAuthProvisionedLoginCommit): Promise<void> {
    const { user, session } = commit;
    try {
      await this.assertExternalIdentitiesAvailable(user, commit.userOperation === "update" ? user.userId : undefined);
      await withPostgresTenantClient(this.pool, sessionTenantScope(session), async (client, tenant) => {
        await client.query("begin");
        try {
          if (commit.requireNoExistingUsers) {
            await client.query("select pg_advisory_xact_lock(hashtext('platform-auth-bootstrap'))");
            const existingUsers = await client.query<{ count: number }>(
              "select count(*)::int as count from platform_auth_users where organization_id = $1",
              [tenant.organizationId]
            );
            if (Number(existingUsers.rows[0]?.count ?? 0) > 0) {
              throw new PlatformAuthError("bootstrap is only allowed before the first user exists", 409);
            }
          }
          for (const group of commit.createdGroups) {
            if (group.organizationId !== tenant.organizationId || group.defaultSpaceId !== tenant.spaceId) {
              throw new PlatformAuthError("external group tenant does not match login tenant", 409);
            }
            await client.query(
              `insert into platform_auth_groups
                (group_id, name, name_normalized, display_name, description,
                 status, roles, permissions, realm_id, organization_id, default_space_id, metadata,
                 created_at, updated_at, disabled_at)
               values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb, $13, $14, $15)`,
              [
                group.groupId, group.name, group.nameNormalized, group.displayName, group.description ?? null,
                group.status, group.roles, group.permissions, group.realmId || DEFAULT_PLATFORM_AUTH_REALM_ID,
                tenant.organizationId, tenant.spaceId, JSON.stringify(groupMetadata(group)),
                group.createdAt, group.updatedAt, group.disabledAt ?? null
              ]
            );
          }
          if (commit.userOperation === "create") await this.createUserWithClient(client, user);
          else await this.updateUserWithClient(client, user, commit.expectedUserUpdatedAt);
          if (commit.userOperation === "create" && commit.publicRegistration) {
            await this.onRegistrationTransaction?.({ client, tenant, userId: user.userId, issuedAt: session.issuedAt });
          }
          const project = commit.starterProject;
          if (project) {
            const namespace = foundryRuntimeId();
            await upsertPostgresProject(client, {
              kind: "project.upsert", ...tenant, namespace, project, expectedUpdatedAt: null
            });
            await appendPostgresEvent(client, {
              ...tenant, namespace, area: "projects", eventType: "project.created", recordId: project.projectId,
              payload: {
                event: "project.created", projectId: project.projectId, name: project.name, status: project.status,
                updatedAt: project.updatedAt, updatedBy: project.updatedBy
              }
            });
          }
          await client.query(
            `insert into platform_auth_sessions
              (session_id, user_id, organization_id, space_id, token_hash, issued_at, expires_at, last_seen_at,
               revoked_at, revoked_reason, credential_source, user_agent, ip_address, metadata)
              values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14::jsonb || ${platformAuthUsageLedgerStartSql})`,
            [
              session.sessionId, session.userId, tenant.organizationId, tenant.spaceId, session.tokenHash,
              session.issuedAt, session.expiresAt, session.lastSeenAt, session.revokedAt ?? null,
              session.revokedReason ?? null, session.credentialSource ?? "cookie", session.userAgent ?? null,
              session.ipAddress ?? null,
              JSON.stringify(platformAuthSessionMetadata(session))
            ]
          );
          for (const event of commit.events) {
            await client.query(
              `insert into platform_auth_events
                (event_type, user_id, actor_user_id, session_id, organization_id, space_id, ip_address, user_agent, payload)
               values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
              [
                event.eventType, event.userId ?? null, event.actorUserId ?? null, event.sessionId ?? null,
                tenant.organizationId, tenant.spaceId, event.ipAddress ?? null, event.userAgent ?? null,
                event.payload ?? {}
              ]
            );
          }
          await client.query("commit");
        } catch (error) {
          await client.query("rollback");
          throw error;
        }
      });
    } catch (error) {
      if (error instanceof Error && /duplicate key/i.test(error.message)) {
        throw new PlatformAuthError("external login principal already exists", 409);
      }
      throw error;
    }
  }

  async listSessions(
    userId?: string,
    scope: PlatformTenantScope = {},
    options: PlatformAuthSessionListOptions = {}
  ): Promise<PlatformAuthStoredSession[]> {
    const tenant = platformTenantScope(scope);
    const limit = normalizeListLimit(options.limit, 1000);
    const values: unknown[] = [tenant.organizationId, tenant.spaceId];
    const where = ["organization_id = $1", "space_id = $2"];
    if (userId) {
      values.push(userId);
      where.push(`user_id = $${values.length}`);
    }
    if (options.activeOnly) {
      where.push("revoked_at is null", "expires_at > now()");
    }
    if (options.cursorIssuedAt && options.cursorSessionId) {
      values.push(options.cursorIssuedAt, options.cursorSessionId);
      where.push(`(issued_at, session_id) < ($${values.length - 1}::timestamptz, $${values.length})`);
    }
    values.push(limit);
    const result = await queryPostgresTenant(
      this.pool,
      scope,
      `select *
       from platform_auth_sessions
       where ${where.join(" and ")}
       order by issued_at desc, session_id desc
       limit $${values.length}`,
      values
    );
    return result.rows.map(mapPostgresPlatformAuthSession);
  }

  async countSessions(scope: PlatformTenantScope = {}, userId?: string) {
    const tenant = platformTenantScope(scope);
    const values: unknown[] = [tenant.organizationId, tenant.spaceId];
    const userFilter = userId ? ` and user_id = $${values.push(userId)}` : "";
    const result = await queryPostgresTenant(
      this.pool,
      scope,
      `select
         count(*)::int as total,
         count(*) filter (where revoked_at is null and expires_at > now())::int as active
       from platform_auth_sessions
       where organization_id = $1 and space_id = $2${userFilter}`,
      values
    );
    return {
      active: Number(result.rows[0]?.active ?? 0),
      total: Number(result.rows[0]?.total ?? 0)
    };
  }

  async getSession(sessionId: string, scope: PlatformTenantScope = {}): Promise<PlatformAuthStoredSession | null> {
    const tenant = platformTenantScope(scope);
    const result = await queryPostgresTenant(
      this.pool,
      scope,
      "select * from platform_auth_sessions where organization_id = $1 and space_id = $2 and session_id = $3",
      [tenant.organizationId, tenant.spaceId, sessionId]
    );
    return result.rows[0] ? mapPostgresPlatformAuthSession(result.rows[0]) : null;
  }

  async countActiveSessions(scope: PlatformTenantScope = {}): Promise<number> {
    const tenant = platformTenantScope(scope);
    const result = await queryPostgresTenant(
      this.pool,
      scope,
      `select count(*)::int as count
       from platform_auth_sessions
       where organization_id = $1
         and space_id = $2
         and revoked_at is null
         and expires_at > now()`,
      [tenant.organizationId, tenant.spaceId]
    );
    return Number(result.rows[0]?.count ?? 0);
  }

  async updateSessionSeen(sessionId: string, at: string, scope: PlatformTenantScope = {}): Promise<void> {
    const tenant = platformTenantScope(scope);
    await queryPostgresTenant(
      this.pool,
      scope,
      `update platform_auth_sessions
       set last_seen_at = $2::timestamptz
       where session_id = $1
         and organization_id = $3
         and space_id = $4
         and last_seen_at <= $2::timestamptz - ($5::double precision * interval '1 millisecond')`,
      [
        sessionId,
        at,
        tenant.organizationId,
        tenant.spaceId,
        PLATFORM_AUTH_SESSION_LAST_SEEN_WRITE_INTERVAL_MS
      ]
    );
  }

  async rotateNativeSession(
    current: PlatformAuthStoredSession,
    next: PlatformAuthStoredSession,
    expectedRefreshTokenHash: string,
    event: Omit<Parameters<PlatformAuthRepository["appendEvent"]>[0], "userId" | "sessionId" | "organizationId" | "spaceId">
  ): Promise<boolean> {
    return rotatePostgresNativeSession(this.pool, current, next, expectedRefreshTokenHash, event);
  }

  async revokeSession(sessionId: string, reason: string, scope: PlatformTenantScope = {}): Promise<void> {
    await queryPostgresTenant(
      this.pool,
      scope,
      "update platform_auth_sessions set revoked_at = coalesce(revoked_at, now()), revoked_reason = coalesce(revoked_reason, $2) where session_id = $1",
      [sessionId, reason]
    );
  }

  async commitSessionRevocation(
    session: PlatformAuthStoredSession,
    reason: string,
    event: Omit<Parameters<PlatformAuthRepository["appendEvent"]>[0], "userId" | "sessionId" | "organizationId" | "spaceId">
  ): Promise<void> {
    await withPostgresTenantClient(this.pool, sessionTenantScope(session), async (client) => {
      await client.query("begin");
      try {
        const result = await client.query(
          `update platform_auth_sessions
           set revoked_at = coalesce(revoked_at, now()), revoked_reason = coalesce(revoked_reason, $2)
           where session_id = $1 and organization_id = $3 and space_id = $4`,
          [
            session.sessionId,
            reason,
            session.organizationId || DEFAULT_PLATFORM_ORGANIZATION_ID,
            session.spaceId || DEFAULT_PLATFORM_SPACE_ID
          ]
        );
        if (!result.rowCount) throw new PlatformAuthError("session not found", 404);
        await client.query(
          `insert into platform_auth_events
            (event_type, user_id, actor_user_id, session_id, organization_id, space_id, ip_address, user_agent, payload)
           values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
          [
            event.eventType,
            session.userId,
            event.actorUserId ?? null,
            session.sessionId,
            session.organizationId || DEFAULT_PLATFORM_ORGANIZATION_ID,
            session.spaceId || DEFAULT_PLATFORM_SPACE_ID,
            event.ipAddress ?? null,
            event.userAgent ?? null,
            event.payload ?? {}
          ]
        );
        await client.query("commit");
      } catch (error) {
        await client.query("rollback");
        throw error;
      }
    });
  }

  async restoreSession(session: PlatformAuthStoredSession): Promise<void> {
    await queryPostgresTenant(
      this.pool,
      sessionTenantScope(session),
      `update platform_auth_sessions
       set user_id = $2,
           organization_id = $3,
           space_id = $4,
           token_hash = $5,
           issued_at = $6,
           expires_at = $7,
           last_seen_at = $8,
           revoked_at = $9,
           revoked_reason = $10,
           credential_source = $11,
           user_agent = $12,
           ip_address = $13,
           metadata = $14::jsonb
       where session_id = $1`,
      [
        session.sessionId,
        session.userId,
        session.organizationId || DEFAULT_PLATFORM_ORGANIZATION_ID,
        session.spaceId || DEFAULT_PLATFORM_SPACE_ID,
        session.tokenHash,
        session.issuedAt,
        session.expiresAt,
        session.lastSeenAt,
        session.revokedAt ?? null,
        session.revokedReason ?? null,
        session.credentialSource,
        session.userAgent ?? null,
        session.ipAddress ?? null,
        JSON.stringify(platformAuthSessionMetadata(session))
      ]
    );
  }

  async deleteSession(sessionId: string, scope: PlatformTenantScope = {}): Promise<void> {
    await queryPostgresTenant(
      this.pool,
      scope,
      "delete from platform_auth_sessions where session_id = $1",
      [sessionId]
    );
  }

  async revokeUserSessions(
    userId: string,
    reason: string,
    exceptSessionId?: string,
    scope: PlatformTenantScope = {}
  ): Promise<number> {
    const result = exceptSessionId
      ? await queryPostgresTenant(
        this.pool,
        scope,
        `update platform_auth_sessions
         set revoked_at = now(), revoked_reason = $2
         where user_id = $1 and revoked_at is null and session_id <> $3`,
        [userId, reason, exceptSessionId]
      )
      : await queryPostgresTenant(
        this.pool,
        scope,
        `update platform_auth_sessions
         set revoked_at = now(), revoked_reason = $2
         where user_id = $1 and revoked_at is null`,
        [userId, reason]
      );
    return result.rowCount ?? 0;
  }

  async commitOtherSessionRevocations(
    userId: string,
    reason: string,
    currentSessionId: string,
    scope: PlatformTenantScope,
    event: Omit<Parameters<PlatformAuthRepository["appendEvent"]>[0], "userId" | "sessionId" | "organizationId" | "spaceId">
  ): Promise<number> {
    return await withPostgresTenantClient(this.pool, scope, async (client, tenant) => {
      await client.query("begin");
      try {
        const result = await client.query(
          `update platform_auth_sessions
           set revoked_at = now(), revoked_reason = $2
           where user_id = $1
             and organization_id = $3
             and space_id = $4
             and revoked_at is null
             and session_id <> $5`,
          [userId, reason, tenant.organizationId, tenant.spaceId, currentSessionId]
        );
        const revokedSessions = result.rowCount ?? 0;
        await client.query(
          `insert into platform_auth_events
            (event_type, user_id, actor_user_id, session_id, organization_id, space_id, ip_address, user_agent, payload)
           values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
          [
            event.eventType,
            userId,
            event.actorUserId ?? null,
            currentSessionId,
            tenant.organizationId,
            tenant.spaceId,
            event.ipAddress ?? null,
            event.userAgent ?? null,
            { ...event.payload, revokedSessions }
          ]
        );
        await client.query("commit");
        return revokedSessions;
      } catch (error) {
        await client.query("rollback");
        throw error;
      }
    });
  }

  async listEvents(query: PlatformAuthAuditEventQuery = {}, scope: PlatformTenantScope = {}): Promise<PlatformAuthStoredEvent[]> {
    const tenant = platformTenantScope(scope);
    const where: string[] = ["organization_id = $1", "space_id = $2"];
    const values: unknown[] = [tenant.organizationId, tenant.spaceId];
    const addFilter = (column: string, value: string | undefined) => {
      if (!value) return;
      values.push(value);
      where.push(`${column} = $${values.length}`);
    };
    addFilter("user_id", query.userId);
    addFilter("actor_user_id", query.actorUserId);
    addFilter("event_type", query.eventType);
    if (query.cursorCreatedAt && query.cursorEventId) {
      values.push(query.cursorCreatedAt, query.cursorEventId);
      where.push(`(created_at, event_id) < ($${values.length - 1}::timestamptz, $${values.length})`);
    }
    values.push(normalizeEventLimit(query.limit));
    const limitRef = `$${values.length}`;
    const result = await queryPostgresTenant(
      this.pool,
      scope,
      `select * from platform_auth_events
       ${where.length ? `where ${where.join(" and ")}` : ""}
       order by created_at desc, event_id desc
       limit ${limitRef}`,
      values
    );
    return result.rows.map((row) => this.mapEvent(row));
  }

  async countEvents(query: PlatformAuthAuditEventQuery = {}, scope: PlatformTenantScope = {}) {
    const tenant = platformTenantScope(scope);
    const where: string[] = ["organization_id = $1", "space_id = $2"];
    const values: unknown[] = [tenant.organizationId, tenant.spaceId];
    const addFilter = (column: string, value: string | undefined) => {
      if (!value) return;
      values.push(value);
      where.push(`${column} = $${values.length}`);
    };
    addFilter("user_id", query.userId);
    addFilter("actor_user_id", query.actorUserId);
    addFilter("event_type", query.eventType);
    const result = await queryPostgresTenant(
      this.pool,
      scope,
      `select event_type, count(*)::int as count
       from platform_auth_events
       where ${where.join(" and ")}
       group by event_type`,
      values
    );
    const byEventType = Object.fromEntries(result.rows.map((row) => [String(row.event_type), Number(row.count ?? 0)]));
    return {
      total: Object.values(byEventType).reduce((sum, count) => sum + count, 0),
      byEventType
    };
  }

  async appendEvent(event: Parameters<PlatformAuthRepository["appendEvent"]>[0]): Promise<void> {
    await queryPostgresTenant(
      this.pool,
      eventTenantScope(event),
      `insert into platform_auth_events
        (event_type, user_id, actor_user_id, session_id, organization_id, space_id, ip_address, user_agent, payload)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        event.eventType,
        event.userId ?? null,
        event.actorUserId ?? null,
        event.sessionId ?? null,
        event.organizationId ?? DEFAULT_PLATFORM_ORGANIZATION_ID,
        event.spaceId ?? DEFAULT_PLATFORM_SPACE_ID,
        event.ipAddress ?? null,
        event.userAgent ?? null,
        event.payload ?? {}
      ]
    );
  }

  private async createUserWithClient(client: pg.PoolClient, user: PlatformAuthStoredUser): Promise<void> {
    await client.query(
      `insert into platform_auth_users
        (user_id, username, username_normalized, email, email_normalized, display_name,
         password_hash, password_algorithm, password_updated_at, status, roles,
         permissions, locale, realm_id, organization_id, default_space_id, external_identities,
         mfa, metadata, created_at, updated_at, last_login_at, disabled_at)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14,
               $15, $16, $17::jsonb, $18::jsonb, $19::jsonb, $20, $21, $22, $23)`,
      [
        user.userId, user.username, user.usernameNormalized, user.email ?? null, user.emailNormalized ?? null,
        user.displayName, user.passwordHash, user.passwordAlgorithm, user.passwordUpdatedAt, user.status,
        user.roles, user.permissions, user.locale ?? null, user.realmId || DEFAULT_PLATFORM_AUTH_REALM_ID,
        user.organizationId || DEFAULT_PLATFORM_ORGANIZATION_ID,
        user.defaultSpaceId || DEFAULT_PLATFORM_SPACE_ID,
        JSON.stringify(user.externalIdentities), JSON.stringify(user.mfa ?? {}),
        JSON.stringify(userMetadata(user)), user.createdAt, user.updatedAt, user.lastLoginAt ?? null,
        user.disabledAt ?? null
      ]
    );
    await this.replaceUserGroupMemberships(client, user);
  }

  private async updateUserWithClient(
    client: pg.PoolClient,
    user: PlatformAuthStoredUser,
    expectedUpdatedAt?: string
  ): Promise<void> {
    const result = await client.query(
      `update platform_auth_users
       set email = $2,
           email_normalized = $3,
           display_name = $4,
           password_hash = $5,
           password_algorithm = $6,
           password_updated_at = $7,
           status = $8,
           roles = $9,
           permissions = $10,
           locale = $11,
           realm_id = $12,
           organization_id = $13,
           default_space_id = $14,
           external_identities = $15::jsonb,
           mfa = $16::jsonb,
           metadata = $17::jsonb,
           updated_at = greatest(updated_at, $18::timestamptz),
           last_login_at = case
             when $19::timestamptz is null then last_login_at
             else greatest(coalesce(last_login_at, $19::timestamptz), $19::timestamptz)
           end,
           disabled_at = $20
       where organization_id = $13 and user_id = $1${expectedUpdatedAt === undefined ? "" : " and updated_at = $21::timestamptz"}`,
      [
        user.userId,
        user.email ?? null,
        user.emailNormalized ?? null,
        user.displayName,
        user.passwordHash,
        user.passwordAlgorithm,
        user.passwordUpdatedAt,
        user.status,
        user.roles,
        user.permissions,
        user.locale ?? null,
        user.realmId || DEFAULT_PLATFORM_AUTH_REALM_ID,
        user.organizationId || DEFAULT_PLATFORM_ORGANIZATION_ID,
        user.defaultSpaceId || DEFAULT_PLATFORM_SPACE_ID,
        JSON.stringify(user.externalIdentities),
        JSON.stringify(user.mfa ?? {}),
        JSON.stringify(userMetadata(user)),
        user.updatedAt,
        user.lastLoginAt ?? null,
        user.disabledAt ?? null,
        ...(expectedUpdatedAt === undefined ? [] : [expectedUpdatedAt])
      ]
    );
    if (!result.rowCount) {
      throw new PlatformAuthError(
        expectedUpdatedAt === undefined ? "user not found" : "user changed since it was loaded; refresh before saving",
        expectedUpdatedAt === undefined ? 404 : 409
      );
    }
    await this.replaceUserGroupMemberships(client, user);
  }

  private async replaceUserGroupMemberships(
    client: pg.PoolClient,
    user: Pick<PlatformAuthStoredUser, "userId" | "groups" | "organizationId" | "defaultSpaceId">
  ): Promise<void> {
    const organizationId = user.organizationId || DEFAULT_PLATFORM_ORGANIZATION_ID;
    const groupIds = [...new Set(user.groups.map((groupId) => groupId.trim()).filter(Boolean))];
    await client.query(
      `delete from platform_auth_user_group_memberships
       where organization_id = $1 and user_id = $2`,
      [organizationId, user.userId]
    );
    if (!groupIds.length) return;
    await client.query(
      `insert into platform_auth_user_group_memberships
        (organization_id, group_id, user_id)
       select $1, group_ids.group_id, $2
       from unnest($3::text[]) as group_ids(group_id)
       on conflict do nothing`,
      [organizationId, user.userId, groupIds]
    );
  }

  private mapUser(row: Record<string, unknown>): PlatformAuthStoredUser {
    const passwordRisk = mapPasswordRisk(row.metadata);
    const passwordRecovery = mapPasswordRecovery(row.metadata);
    const passwordRecoveryCode = mapPasswordRecoveryCode(row.metadata);
    const security = mapPrincipalSecurityMetadata(row.metadata);
    return {
      userId: String(row.user_id),
      username: String(row.username),
      usernameNormalized: String(row.username_normalized),
      ...(row.email ? { email: String(row.email), emailNormalized: row.email_normalized ? String(row.email_normalized) : normalizeId(String(row.email)) } : {}),
      displayName: String(row.display_name),
      passwordHash: String(row.password_hash),
      passwordAlgorithm: String(row.password_algorithm),
      passwordUpdatedAt: iso(row.password_updated_at as Date | string),
      status: row.status === "disabled" ? "disabled" : "active",
      roles: Array.isArray(row.roles) ? row.roles.map(String) : [],
      groups: Array.isArray(row.groups) ? row.groups.map(String) : [],
      permissions: Array.isArray(row.permissions) ? row.permissions.map(String) : [],
      ...security,
      ...(row.locale ? { locale: String(row.locale) } : {}),
      realmId: typeof row.realm_id === "string" && row.realm_id ? String(row.realm_id) : DEFAULT_PLATFORM_AUTH_REALM_ID,
      organizationId: typeof row.organization_id === "string" && row.organization_id ? String(row.organization_id) : DEFAULT_PLATFORM_ORGANIZATION_ID,
      defaultSpaceId: typeof row.default_space_id === "string" && row.default_space_id ? String(row.default_space_id) : DEFAULT_PLATFORM_SPACE_ID,
      externalIdentities: mapExternalIdentities(row.external_identities),
      mfa: mapMfa(row.mfa),
      ...(passwordRisk ? { passwordRisk } : {}),
      ...(passwordRecovery ? { passwordRecovery } : {}),
      ...(passwordRecoveryCode ? { passwordRecoveryCode } : {}),
      createdAt: iso(row.created_at as Date | string),
      updatedAt: iso(row.updated_at as Date | string),
      ...(row.last_login_at ? { lastLoginAt: iso(row.last_login_at as Date | string) } : {}),
      ...(row.disabled_at ? { disabledAt: iso(row.disabled_at as Date | string) } : {})
    };
  }

  private mapGroup(row: Record<string, unknown>): PlatformAuthStoredGroup {
    const security = mapPrincipalSecurityMetadata(row.metadata);
    return {
      groupId: String(row.group_id),
      name: String(row.name),
      nameNormalized: String(row.name_normalized),
      displayName: String(row.display_name),
      ...(row.description ? { description: String(row.description) } : {}),
      realmId: typeof row.realm_id === "string" && row.realm_id ? String(row.realm_id) : DEFAULT_PLATFORM_AUTH_REALM_ID,
      organizationId: typeof row.organization_id === "string" && row.organization_id ? String(row.organization_id) : DEFAULT_PLATFORM_ORGANIZATION_ID,
      defaultSpaceId: typeof row.default_space_id === "string" && row.default_space_id ? String(row.default_space_id) : DEFAULT_PLATFORM_SPACE_ID,
      status: row.status === "disabled" ? "disabled" : "active",
      roles: Array.isArray(row.roles) ? row.roles.map(String) : [],
      permissions: Array.isArray(row.permissions) ? row.permissions.map(String) : [],
      ...security,
      createdAt: iso(row.created_at as Date | string),
      updatedAt: iso(row.updated_at as Date | string),
      ...(row.disabled_at ? { disabledAt: iso(row.disabled_at as Date | string) } : {})
    };
  }

  private mapServiceAccount(row: Record<string, unknown>): PlatformAuthStoredServiceAccount {
    return {
      serviceAccountId: String(row.service_account_id),
      userId: String(row.user_id),
      name: String(row.name),
      nameNormalized: String(row.name_normalized),
      displayName: String(row.display_name),
      ...(row.description ? { description: String(row.description) } : {}),
      status: row.status === "disabled" ? "disabled" : "active",
      organizationId: typeof row.organization_id === "string" && row.organization_id ? String(row.organization_id) : DEFAULT_PLATFORM_ORGANIZATION_ID,
      defaultSpaceId: typeof row.default_space_id === "string" && row.default_space_id ? String(row.default_space_id) : DEFAULT_PLATFORM_SPACE_ID,
      ...(row.created_by ? { createdBy: String(row.created_by) } : {}),
      createdAt: iso(row.created_at as Date | string),
      updatedAt: iso(row.updated_at as Date | string),
      ...(row.disabled_at ? { disabledAt: iso(row.disabled_at as Date | string) } : {})
    };
  }

  private mapApiKey(row: Record<string, unknown>): PlatformAuthStoredApiKey {
    return {
      apiKeyId: String(row.api_key_id),
      serviceAccountId: String(row.service_account_id),
      userId: String(row.user_id),
      name: String(row.name),
      tokenHash: String(row.token_hash),
      tokenPrefix: String(row.token_prefix),
      status: row.status === "revoked" ? "revoked" : "active",
      organizationId: typeof row.organization_id === "string" && row.organization_id ? String(row.organization_id) : DEFAULT_PLATFORM_ORGANIZATION_ID,
      spaceId: typeof row.space_id === "string" && row.space_id ? String(row.space_id) : DEFAULT_PLATFORM_SPACE_ID,
      ...(row.created_by ? { createdBy: String(row.created_by) } : {}),
      createdAt: iso(row.created_at as Date | string),
      updatedAt: iso(row.updated_at as Date | string),
      ...(row.expires_at ? { expiresAt: iso(row.expires_at as Date | string) } : {}),
      ...(row.last_used_at ? { lastUsedAt: iso(row.last_used_at as Date | string) } : {}),
      ...(row.revoked_at ? { revokedAt: iso(row.revoked_at as Date | string) } : {}),
      ...(row.revoked_by ? { revokedBy: String(row.revoked_by) } : {}),
      ...(row.revoked_reason ? { revokedReason: String(row.revoked_reason) } : {})
    };
  }

  private mapIdentitySource(row: Record<string, unknown>): PlatformAuthStoredIdentitySource {
    const metadata = objectRecord(row.metadata);
    const scopes = Array.isArray(metadata.scopes) ? metadata.scopes.map(String).filter(Boolean) : undefined;
    const emailDomains = Array.isArray(metadata.emailDomains) ? metadata.emailDomains.map(String).filter(Boolean) : undefined;
    return {
      sourceId: String(row.source_id),
      realmId: String(row.realm_id || row.source_id),
      name: String(row.name),
      displayName: String(row.display_name),
      ...(row.description ? { description: String(row.description) } : {}),
      organizationId: typeof row.organization_id === "string" && row.organization_id ? String(row.organization_id) : DEFAULT_PLATFORM_ORGANIZATION_ID,
      defaultSpaceId: typeof row.default_space_id === "string" && row.default_space_id ? String(row.default_space_id) : DEFAULT_PLATFORM_SPACE_ID,
      type: row.source_type === "saml" || row.source_type === "oidc" || row.source_type === "adfs"
        ? row.source_type
        : "internal",
      status: row.status === "disabled" ? "disabled" : "active",
      authenticationMode: row.authentication_mode === "external_sso" ? "external_sso" : "local_password",
      userProvisioning: mapProvisioningMode(row.user_provisioning),
      groupProvisioning: mapProvisioningMode(row.group_provisioning),
      managedInPlatform: row.managed_in_platform !== false,
      loginEnabled: row.login_enabled !== false,
      ...(emailDomains?.length ? { emailDomains } : {}),
      createdAt: iso(row.created_at as Date | string),
      updatedAt: iso(row.updated_at as Date | string),
      ...(typeof metadata.discoveryUrl === "string" ? { discoveryUrl: metadata.discoveryUrl } : {}),
      ...(row.issuer ? { issuer: String(row.issuer) } : {}),
      ...(typeof metadata.clientId === "string" ? { clientId: metadata.clientId } : {}),
      ...(isPlatformSecretRef(metadata.clientSecretRef) ? { clientSecretRef: metadata.clientSecretRef } : {}),
      ...(typeof metadata.authorizationEndpoint === "string" ? { authorizationEndpoint: metadata.authorizationEndpoint } : {}),
      ...(typeof metadata.tokenEndpoint === "string" ? { tokenEndpoint: metadata.tokenEndpoint } : {}),
      ...(typeof metadata.jwksUri === "string" ? { jwksUri: metadata.jwksUri } : {}),
      ...(scopes?.length ? { scopes } : {}),
      ...(typeof metadata.groupClaim === "string" ? { groupClaim: metadata.groupClaim } : {}),
      ...(typeof metadata.ssoUrl === "string" ? { ssoUrl: metadata.ssoUrl } : {}),
      ...(typeof metadata.entityId === "string" ? { entityId: metadata.entityId } : {}),
      ...(typeof metadata.x509Certificate === "string" ? { x509Certificate: metadata.x509Certificate } : {}),
      ...(typeof metadata.x509CertificateFingerprint === "string" ? { x509CertificateFingerprint: metadata.x509CertificateFingerprint } : {})
    };
  }

  private mapEvent(row: Record<string, unknown>): PlatformAuthStoredEvent {
    const payload = row.payload && typeof row.payload === "object" && !Array.isArray(row.payload)
      ? row.payload as Record<string, unknown>
      : {};
    return {
      eventId: String(row.event_id),
      eventType: String(row.event_type),
      ...(row.user_id ? { userId: String(row.user_id) } : {}),
      ...(row.actor_user_id ? { actorUserId: String(row.actor_user_id) } : {}),
      ...(row.session_id ? { sessionId: String(row.session_id) } : {}),
      organizationId: typeof row.organization_id === "string" && row.organization_id ? String(row.organization_id) : DEFAULT_PLATFORM_ORGANIZATION_ID,
      spaceId: typeof row.space_id === "string" && row.space_id ? String(row.space_id) : DEFAULT_PLATFORM_SPACE_ID,
      ...(row.ip_address ? { ipAddress: String(row.ip_address) } : {}),
      ...(row.user_agent ? { userAgent: String(row.user_agent) } : {}),
      payload,
      createdAt: iso(row.created_at as Date | string)
    };
  }

  private async assertExternalIdentitiesAvailable(user: PlatformAuthStoredUser, excludingUserId?: string): Promise<void> {
    for (const identity of user.externalIdentities) {
      const existing = await this.findUserByExternalIdentity(identity.sourceId, identity.subject, userTenantScope(user));
      if (existing && existing.userId !== excludingUserId) {
        throw new PlatformAuthError("external identity already exists", 409);
      }
    }
  }
}
