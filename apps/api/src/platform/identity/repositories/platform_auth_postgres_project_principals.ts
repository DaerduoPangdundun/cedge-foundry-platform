import type pg from "pg";
import { queryPostgresTenant } from "../../../core/persistence/postgres/platform_persistence_postgres_tenant.js";
import { platformTenantScope, type PlatformTenantScope } from "../../tenancy/platform_tenant_scope.js";
import type { PlatformAuthProjectPrincipalDirectoryOptions, PlatformAuthProjectPrincipalRecord } from "./platform_auth_repository.js";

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

export async function listPostgresProjectPrincipals(
  pool: pg.Pool,
  scope: PlatformTenantScope,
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
    pool,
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

export async function countPostgresProjectPrincipals(
  pool: pg.Pool,
  scope: PlatformTenantScope,
  options: Pick<PlatformAuthProjectPrincipalDirectoryOptions, "search" | "principalType" | "status"> = {}
): Promise<number> {
  const tenant = platformTenantScope(scope);
  const values: unknown[] = [tenant.organizationId];
  const where = platformAuthProjectPrincipalWhere(options, values);
  const result = await queryPostgresTenant<{ count: number }>(
    pool,
    scope,
    `${PLATFORM_AUTH_PROJECT_PRINCIPALS_CTE}
     select count(*)::int as count
     from principals
     ${where.length ? `where ${where.join(" and ")}` : ""}`,
    values
  );
  return Number(result.rows[0]?.count ?? 0);
}
