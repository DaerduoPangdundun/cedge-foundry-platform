import type pg from "pg";
import type { DataConnectionBackgroundScopeReader, DataConnectionBackgroundWorkerKind } from "../../platform_persistence_extensions.js";
import { platformSystemTenantScope, type ResolvedPlatformTenantScope } from "../../../../platform/tenancy/platform_tenant_scope.js";
import { boundedLimit } from "../platform_persistence_postgres_model.js";
import { queryPostgresTenant } from "../platform_persistence_postgres_tenant.js";

export async function listPostgresDataConnectionBackgroundScopesPage(
  pool: pg.Pool,
  namespace: string,
  kind: DataConnectionBackgroundWorkerKind,
  options: Parameters<DataConnectionBackgroundScopeReader>[0]
): ReturnType<DataConnectionBackgroundScopeReader> {
  const system = platformSystemTenantScope();
  const limit = boundedLimit(options.limit, 10, 100);
  const params: unknown[] = [system.organizationId, system.spaceId, namespace, kind];
  const afterCursor = options.cursor ? "and (tenant_organization_id, tenant_space_id) > ($5, $6)" : "";
  if (options.cursor) params.push(options.cursor.organizationId, options.cursor.spaceId);
  params.push(limit + 1);
  const result = await queryPostgresTenant<ResolvedPlatformTenantScope>(pool, system,
    `select tenant_organization_id as "organizationId", tenant_space_id as "spaceId"
     from platform_data_connection_background_scopes
     where organization_id = $1 and space_id = $2 and namespace = $3 and worker_kind = $4
       and member_count > 0 ${afterCursor}
     order by tenant_organization_id, tenant_space_id
     limit $${params.length}`, params);
  const scopes = result.rows.slice(0, limit);
  return { scopes, ...(result.rows.length > limit ? { nextCursor: scopes.at(-1) } : {}) };
}
