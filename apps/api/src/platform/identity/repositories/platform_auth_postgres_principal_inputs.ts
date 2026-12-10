import type pg from "pg";
import {PlatformAuthError, platformAuthBuiltInRoleFlags, type PlatformAuthAuthorizationModelResponse, type PlatformAuthStoredUser, type PlatformAuthStoredGroup} from "../model/platform_auth_model.js";
import {queryPostgresTenant,type PostgresTenantClient} from "../../../core/persistence/postgres/platform_persistence_postgres_tenant.js";
import {platformTenantScope, type PlatformTenantScope} from "../../tenancy/platform_tenant_scope.js";
import {textArray} from "./platform_auth_postgres_repository_helpers.js";

interface PrincipalInputRowMappers {
  mapUser(row: Record<string, unknown>): PlatformAuthStoredUser;
  mapGroup(row: Record<string, unknown>): PlatformAuthStoredGroup;
}

export const PLATFORM_AUTH_USER_SELECT = `users.*,
       coalesce(
         (select array_agg(membership.group_id order by membership.group_id)
          from platform_auth_user_group_memberships membership
          where membership.organization_id = users.organization_id
            and membership.user_id = users.user_id),
         array[]::text[]
       ) as groups`;
const PLATFORM_AUTH_AUTHORIZATION_CATALOG_SELECT = `select
        coalesce((select jsonb_agg(jsonb_build_object(
          'permission_id', permission_id,
          'label', label,
          'description', description,
          'category', category,
          'grants_all', grants_all,
          'built_in', built_in
        ) order by category, label, permission_id)
        from platform_auth_permissions
        where status = 'active'), '[]'::jsonb) as permission_rows,
        coalesce((select jsonb_agg(jsonb_build_object(
          'role_id', role_id,
          'label', label,
          'description', description,
          'built_in', built_in
        ) order by role_id)
        from platform_auth_roles
        where status = 'active'), '[]'::jsonb) as role_rows,
        coalesce((select jsonb_agg(jsonb_build_object(
          'role_id', role_id,
          'permission_id', permission_id
        ) order by role_id, permission_id)
        from platform_auth_role_permissions), '[]'::jsonb) as role_permission_rows,
        coalesce((select jsonb_agg(jsonb_build_object(
          'role_set_id', role_set_id,
          'scope', scope,
          'label', label,
          'description', description,
          'built_in', built_in
        ) order by scope, label, role_set_id)
        from platform_auth_role_sets
        where status = 'active'), '[]'::jsonb) as role_set_rows,
        coalesce((select jsonb_agg(jsonb_build_object(
          'role_set_id', role_set_id,
          'column_id', column_id,
          'label', label,
          'description', description,
          'permissions', permissions,
          'includes', includes
        ) order by role_set_id, sort_order, column_id)
        from platform_auth_role_set_columns), '[]'::jsonb) as role_set_column_rows,
        coalesce((select jsonb_agg(jsonb_build_object(
          'role_set_id', role_set_id,
          'group_id', group_id,
          'label', label
        ) order by role_set_id, sort_order, group_id)
        from platform_auth_role_set_operation_groups), '[]'::jsonb) as role_set_group_rows,
        coalesce((select jsonb_agg(jsonb_build_object(
          'role_set_id', role_set_id,
          'group_id', group_id,
          'operation_id', operation_id,
          'label', label,
          'description', description,
          'grants', grants
        ) order by role_set_id, group_id, sort_order, operation_id)
        from platform_auth_role_set_operations), '[]'::jsonb) as role_set_operation_rows`;

export async function readPostgresAuthorizationModel(pool: pg.Pool): Promise<PlatformAuthAuthorizationModelResponse | null> {
  return mapPostgresAuthorizationModelRows(await pool.query(PLATFORM_AUTH_AUTHORIZATION_CATALOG_SELECT));
}

/** Fresh active-user inputs from a single statement under the existing tenant
 * context. No decision, catalog or Promise survives this invocation. */
export function readPostgresObjectSecurityPrincipalInputs(pool: pg.Pool, userId: string, scope: PlatformTenantScope, ports: PrincipalInputRowMappers) {
  return readPrincipalInputs(userId, scope, ports, (tenant, sql, params) => queryPostgresTenant(pool, tenant, sql, params));
}

/** Same statement/mapping, on an already tenant-bound private checkpoint client. */
export function readPostgresObjectSecurityPrincipalInputsOnClient(client: PostgresTenantClient, userId: string, scope: PlatformTenantScope, ports: PrincipalInputRowMappers) {
  return readPrincipalInputs(userId, scope, ports, (_tenant, sql, params) => client.query(sql, params));
}

async function readPrincipalInputs(userId: string, scope: PlatformTenantScope, ports: PrincipalInputRowMappers,
  query: (tenant: PlatformTenantScope, sql: string, params: unknown[]) => Promise<pg.QueryResult>): Promise<import("./platform_auth_repository.js").PlatformAuthObjectSecurityPrincipalInputs> {
  // Normalize and capture before pool.connect can yield. User/group filtering
  // deliberately remains organization-wide, exactly like the original ports.
  const resolved = platformTenantScope({...scope});
  const tenant = {organizationId: resolved.organizationId, spaceId: resolved.spaceId};
  const expectedUserId = userId;
  const {mapUser, mapGroup} = ports;
  const result = await query(tenant,
    `with principal_user as (
       select ${PLATFORM_AUTH_USER_SELECT}
       from platform_auth_users users
       where users.organization_id = $1 and users.user_id = $2
     ), principal_groups as (
       select * from platform_auth_groups where organization_id = $1
     ), authorization_catalog as (
${PLATFORM_AUTH_AUTHORIZATION_CATALOG_SELECT}
     )
     select coalesce((select jsonb_agg(to_jsonb(u)) from principal_user u), '[]'::jsonb) as user_rows,
            coalesce((select jsonb_agg(to_jsonb(g) order by g.name, g.group_id) from principal_groups g), '[]'::jsonb) as group_rows,
            authorization_catalog.*
     from authorization_catalog`, [tenant.organizationId, expectedUserId]);
  const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
  const row = result.rows[0] as Record<string, unknown> | undefined;
  if (result.rows.length !== 1 || !record(row) || !Array.isArray(row.user_rows) || row.user_rows.length > 1)
    throw new PlatformAuthError("principal input response is invalid", 503);
  const userRow = row.user_rows[0];
  if (userRow === undefined) return {user: null, groups: [], authorizationModel: null};
  if (!record(userRow) || userRow.user_id !== expectedUserId || userRow.organization_id !== tenant.organizationId
    || (userRow.status !== "active" && userRow.status !== "disabled"))
    throw new PlatformAuthError("principal user response is invalid", 503);
  // Original resolver does not require or decode groups/model for an inactive
  // or absent user. Preserve that denial even if unrelated catalogs are bad.
  if (userRow.status !== "active") return {user: mapUser(userRow), groups: [], authorizationModel: null};
  const strings = (value: unknown): value is string[] => Array.isArray(value) && value.every(item => typeof item === "string");
  if (!strings(userRow.roles) || !strings(userRow.groups) || !strings(userRow.permissions) || !Array.isArray(userRow.external_identities))
    throw new PlatformAuthError("principal user grants are invalid", 503);
  const user = mapUser(userRow);
  if (!Array.isArray(row.group_rows) || row.group_rows.some(group => !record(group)
    || typeof group.group_id !== "string" || typeof group.name !== "string" || group.organization_id !== tenant.organizationId
    || (group.status !== "active" && group.status !== "disabled") || !strings(group.roles) || !strings(group.permissions)))
    throw new PlatformAuthError("principal group response is invalid", 503);
  return {user, groups: row.group_rows.map(group => mapGroup(group as Record<string, unknown>)), authorizationModel: mapPostgresAuthorizationModelRows(result)};
}

export function mapPostgresAuthorizationModelRows(result: Pick<pg.QueryResult<pg.QueryResultRow>, "rows">): PlatformAuthAuthorizationModelResponse | null {
  const catalog = result.rows[0] as Record<string, unknown> | undefined;
  const names = [
    "permission_rows",
    "role_rows",
    "role_permission_rows",
    "role_set_rows",
    "role_set_column_rows",
    "role_set_group_rows",
    "role_set_operation_rows"
  ] as const;
  if (result.rows.length !== 1 || !catalog || typeof catalog !== "object" || Array.isArray(catalog)
    || !names.every((name) => Array.isArray(catalog[name]))) {
    throw new PlatformAuthError("authorization model catalog response is invalid", 503);
  }
  const [permissionRows, roleRows, rolePermissionRows, roleSetRows, roleSetColumnRows, roleSetGroupRows, roleSetOperationRows] = names.map((name) => {
    const rows = catalog[name] as pg.QueryResultRow[];
    return { rows, rowCount: rows.length };
  });

  if (!permissionRows.rowCount && !roleRows.rowCount && !roleSetRows.rowCount) return null;

  const rolePermissions = new Map<string, string[]>();
  for (const row of rolePermissionRows.rows) {
    const roleId = String(row.role_id);
    const permissions = rolePermissions.get(roleId);
    if (permissions) permissions.push(String(row.permission_id));
    else rolePermissions.set(roleId, [String(row.permission_id)]);
  }

  const columnsByRoleSet = new Map<string, PlatformAuthAuthorizationModelResponse["roleSets"][number]["columns"]>();
  for (const row of roleSetColumnRows.rows) {
    const roleSetId = String(row.role_set_id);
    const columns = columnsByRoleSet.get(roleSetId) ?? [];
    columns.push({
      id: String(row.column_id),
      label: String(row.label),
      description: String(row.description ?? ""),
      permissions: textArray(row.permissions),
      ...(textArray(row.includes).length ? { includes: textArray(row.includes) } : {})
    });
    columnsByRoleSet.set(roleSetId, columns);
  }

  const operationsByGroup = new Map<string, PlatformAuthAuthorizationModelResponse["roleSets"][number]["operationGroups"][number]["operations"]>();
  for (const row of roleSetOperationRows.rows) {
    const key = `${String(row.role_set_id)}\0${String(row.group_id)}`;
    const operations = operationsByGroup.get(key) ?? [];
    operations.push({
      id: String(row.operation_id),
      label: String(row.label),
      ...(row.description ? { description: String(row.description) } : {}),
      grants: textArray(row.grants)
    });
    operationsByGroup.set(key, operations);
  }

  const operationGroupsByRoleSet = new Map<string, PlatformAuthAuthorizationModelResponse["roleSets"][number]["operationGroups"]>();
  for (const row of roleSetGroupRows.rows) {
    const roleSetId = String(row.role_set_id);
    const groupId = String(row.group_id);
    const operationGroups = operationGroupsByRoleSet.get(roleSetId) ?? [];
    operationGroups.push({
      id: groupId,
      label: String(row.label),
      operations: operationsByGroup.get(`${roleSetId}\0${groupId}`) ?? []
    });
    operationGroupsByRoleSet.set(roleSetId, operationGroups);
  }

  const builtInRoles = platformAuthBuiltInRoleFlags();

  return {
    ok: true,
    kind: "platform_auth_authorization_model",
    generatedAt: new Date().toISOString(),
    permissions: permissionRows.rows.map((row) => ({
      id: String(row.permission_id),
      label: String(row.label),
      description: String(row.description ?? ""),
      category: String(row.category),
      ...(row.grants_all === true ? { grantsAll: true } : {}),
      builtIn: row.built_in !== false
    })),
    roles: roleRows.rows.map((row) => {
      const id = String(row.role_id);
      const builtIn = row.built_in !== false;
      const builtInDescriptor = builtIn ? builtInRoles[id] : undefined;
      return {
        id,
        label: String(row.label),
        description: String(row.description ?? ""),
        permissions: rolePermissions.get(id) ?? [],
        builtIn,
        ...(builtInDescriptor?.assignable !== undefined ? { assignable: builtInDescriptor.assignable } : {}),
        ...(builtInDescriptor?.defaultForNewUsers !== undefined
          ? { defaultForNewUsers: builtInDescriptor.defaultForNewUsers }
          : {})
      };
    }),
    roleSets: roleSetRows.rows.map((row) => ({
      id: String(row.role_set_id),
      scope: row.scope === "platform" ? "platform" : "project",
      label: String(row.label),
      description: String(row.description ?? ""),
      builtIn: row.built_in !== false,
      columns: columnsByRoleSet.get(String(row.role_set_id)) ?? [],
      operationGroups: operationGroupsByRoleSet.get(String(row.role_set_id)) ?? []
    }))
  };

}

