import pg from "pg";
import type { PlatformTenantScope, ResolvedPlatformTenantScope } from "../../../platform/tenancy/platform_tenant_scope.js";
import { platformTenantScope } from "../../../platform/tenancy/platform_tenant_scope.js";
import type { PlatformObjectIndexSecurityPlan } from "../../../platform/objects/platform_object_index_persistence.js";
import { serializedPostgresJsonbValue } from "./platform_persistence_postgres_jsonb_batches.js";

const POSTGRES_OBJECT_SECURITY_CONTEXT_MAX_BYTES = 2 * 1024 * 1024;

export interface PostgresTenantSecurityScope extends PlatformTenantScope {
  security?: PlatformObjectIndexSecurityPlan;
  sourceSecurity?: PlatformObjectIndexSecurityPlan;
  linkedSecurity?: PlatformObjectIndexSecurityPlan;
}

export interface PostgresTenantClient {
  query<T extends pg.QueryResultRow = pg.QueryResultRow>(
    sql: string,
    params?: unknown[]
  ): Promise<pg.QueryResult<T>>;
}

export async function setPostgresTenantContext(
  client: PostgresTenantClient,
  scope: PostgresTenantSecurityScope
): Promise<ResolvedPlatformTenantScope> {
  const tenant = platformTenantScope(scope);
  const objectSecurityPlan = postgresObjectSecurityContext(scope);
  await client.query(
    `select set_config('foundry.organization_id', $1, false),
            set_config('foundry.space_id', $2, false),
            set_config('foundry.object_security_plan', $3, false)`,
    [tenant.organizationId, tenant.spaceId, objectSecurityPlan]
  );
  return tenant;
}

export async function resetPostgresTenantContext(
  client: PostgresTenantClient
): Promise<void> {
  await client.query(
    `select set_config('foundry.organization_id', '', false),
            set_config('foundry.space_id', '', false),
            set_config('foundry.object_security_plan', '', false)`
  );
}

export async function releasePostgresTenantClient(
  client: pg.PoolClient,
  operationFailed = false
): Promise<void> {
  try {
    await resetPostgresTenantContext(client);
  } catch (error) {
    const cleanupError = error instanceof Error ? error : new Error(String(error));
    client.release(cleanupError);
    if (!operationFailed) throw cleanupError;
    return;
  }
  client.release();
}

export async function withPostgresTenantClient<T>(
  pool: pg.Pool,
  scope: PostgresTenantSecurityScope,
  task: (client: pg.PoolClient, tenant: ResolvedPlatformTenantScope) => Promise<T>
): Promise<T> {
  const client = await pool.connect();
  let operationFailed = false;
  try {
    const tenant = await setPostgresTenantContext(client, scope);
    return await task(client, tenant);
  } catch (error) {
    operationFailed = true;
    throw error;
  } finally {
    await releasePostgresTenantClient(client, operationFailed);
  }
}

export async function queryPostgresTenant<T extends pg.QueryResultRow = pg.QueryResultRow>(
  pool: pg.Pool,
  scope: PostgresTenantSecurityScope,
  sql: string,
  params: unknown[] = []
): Promise<pg.QueryResult<T>> {
  return withPostgresTenantClient(pool, scope, (client) => client.query<T>(sql, params));
}

export async function queryPostgresTenantWithTimeout<T extends pg.QueryResultRow = pg.QueryResultRow>(
  pool: pg.Pool,
  scope: PostgresTenantSecurityScope,
  timeoutMs: number,
  sql: string,
  params: unknown[] = []
): Promise<pg.QueryResult<T>> {
  return withPostgresTenantClient(pool, scope, async (client) => {
    const previous = await client.query<{ statement_timeout: string }>(
      "select current_setting('statement_timeout') as statement_timeout"
    );
    const previousTimeout = previous.rows[0]?.statement_timeout ?? "30s";
    try {
      await client.query("select set_config('statement_timeout', $1, false)", [`${Math.max(1, Math.floor(timeoutMs))}ms`]);
      return await client.query<T>(sql, params);
    } finally {
      await client.query("select set_config('statement_timeout', $1, false)", [previousTimeout]);
    }
  });
}

function postgresObjectSecurityContext(scope: PostgresTenantSecurityScope): string {
  const plans = [scope.security, scope.sourceSecurity, scope.linkedSecurity]
    .filter((plan): plan is PlatformObjectIndexSecurityPlan => Boolean(plan));
  if (!plans.length) return "";
  const maintenance = plans.filter((plan) => (
    plan.kind === "object_security_disabled" && plan.reason === "trusted_maintenance"
  ));
  if (maintenance.length) {
    if (maintenance.length !== plans.length) {
      throw new Error("Object-security maintenance context cannot be mixed with principal-bound plans.");
    }
    return serializedObjectSecurityContext(
      { kind: "object_security_disabled", reason: "trusted_maintenance" },
      "trusted maintenance plan"
    );
  }
  const denied = plans.find((plan) => plan.kind === "object_security_disabled");
  if (denied) return serializedObjectSecurityContext(denied, "disabled plan");
  const securedPlans = plans.filter((plan): plan is Extract<
    PlatformObjectIndexSecurityPlan,
    { kind: "object_security" }
  > => plan.kind === "object_security");
  const principal = securedPlans[0]!.principal;
  const datasourceAccess = securedPlans[0]!.datasourceAccess;
  const authority = serializedObjectSecurityContext(
    { principal, datasourceAccess: datasourceAccess ?? null },
    "principal authority"
  );
  for (const plan of securedPlans.slice(1)) {
    if (serializedObjectSecurityContext({
      principal: plan.principal,
      datasourceAccess: plan.datasourceAccess ?? null
    }, "linked principal authority") !== authority) {
      throw new Error("Object-security plans in one PostgreSQL statement must share one authoritative principal context.");
    }
  }
  const objectTypes = new Map<string, (typeof securedPlans)[number]["objectTypes"][number]>();
  for (const plan of securedPlans) {
    for (const objectType of plan.objectTypes) objectTypes.set(objectType.id, objectType);
  }
  return serializedObjectSecurityContext({
    kind: "object_security",
    principal,
    ...(datasourceAccess ? {
      datasourceAccess: {
        ...datasourceAccess,
        dataSourcePrefixes: (datasourceAccess.projectIds ?? [])
          .map((projectId) => `dataset:${encodeURIComponent(projectId)}:`)
      }
    } : {}),
    objectTypes: Array.from(objectTypes.values())
  }, "principal-bound plan");
}

function serializedObjectSecurityContext(value: unknown, valueLabel: string): string {
  return serializedPostgresJsonbValue(value, {
    maxBytes: POSTGRES_OBJECT_SECURITY_CONTEXT_MAX_BYTES,
    valueLabel: `Object Security ${valueLabel}`
  }).json;
}
