import pg from "pg";
import {AsyncLocalStorage} from "node:async_hooks";
import type { PlatformTenantScope, ResolvedPlatformTenantScope } from "../../../platform/tenancy/platform_tenant_scope.js";
import { platformTenantScope } from "../../../platform/tenancy/platform_tenant_scope.js";
import type { PlatformObjectIndexSecurityPlan } from "../../../platform/objects/index/platform_object_index_persistence.js";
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

export async function withPostgresTenantReadSnapshot<T>(
  pool: pg.Pool,
  scope: PostgresTenantSecurityScope,
  timeoutMs: number,
  read: (client: pg.PoolClient, discardConnection: (error: unknown) => void) => Promise<T>
): Promise<T> {
  const client = await pool.connect();
  let operationFailed = false;
  let discard: Error | undefined;
  const discardConnection = (error: unknown) => {
    discard ??= error instanceof Error ? error : new Error(String(error));
  };
  // A lost connection can emit while the caller is writing or consuming snapshot data.
  client.on("error", discardConnection);
  try {
    await client.query("begin transaction isolation level repeatable read read only");
    await setPostgresTenantContext(client, scope);
    await client.query("select set_config('statement_timeout', $1, true)", [`${Math.max(1, Math.floor(timeoutMs))}ms`]);
    const result = await read(client, discardConnection);
    if (discard) throw discard;
    await client.query("commit");
    return result;
  } catch (error) {
    operationFailed = true;
    const failure = discard ?? error;
    try {
      if (!discard) await client.query("rollback");
    } catch (cleanupError) {
      discardConnection(cleanupError);
    }
    throw failure;
  } finally {
    try {
      if (discard) client.release(discard);
      else await releasePostgresTenantClient(client, operationFailed);
    } finally {
      client.off("error", discardConnection);
    }
  }
}

interface PostgresTenantQueryIdentity extends ResolvedPlatformTenantScope {
  objectSecurityPlan: string;
}

interface PostgresTenantQueryContext {
  pool: pg.Pool;
  client: pg.PoolClient;
  identity: PostgresTenantQueryIdentity;
  phase: "open" | "closing" | "closed";
  pending: Set<Promise<unknown>>;
  parent?: PostgresTenantQueryContext;
}
const tenantQueryContexts = new AsyncLocalStorage<PostgresTenantQueryContext>();

function tenantQueryContextIdentity(scope: PostgresTenantSecurityScope): PostgresTenantQueryIdentity {
  return { ...platformTenantScope(scope), objectSecurityPlan: postgresObjectSecurityContext(scope) };
}
function currentTenantQueryContext(pool: pg.Pool, scope: PostgresTenantSecurityScope): PostgresTenantQueryContext | undefined {
  const context = tenantQueryContexts.getStore();
  if (!context || context.pool !== pool) return undefined;
  for (let owner: PostgresTenantQueryContext | undefined = context; owner; owner = owner.parent)
    if (owner.phase !== "open") return undefined;
  // An incompatible/invalid scope retains the original fresh-client path,
  // including its existing validation, error and cleanup behavior.
  try {
    const identity = tenantQueryContextIdentity(scope);
    const current = context.identity;
    return current.organizationId === identity.organizationId
      && current.spaceId === identity.spaceId
      && current.objectSecurityPlan === identity.objectSecurityPlan
      ? context
      : undefined;
  } catch {
    return undefined;
  }
}
async function runTenantQueryContext<T>(context: PostgresTenantQueryContext, task: () => Promise<T>): Promise<T> {
  return tenantQueryContexts.run(context, async () => {
    try {return await task();}
    finally {
      context.phase = "closing";
      // Late continuations lose reuse eligibility. Every query already admitted
      // to this client settles before its owner can reset/release the session.
      await Promise.allSettled([...context.pending]);
      context.phase = "closed";
    }
  });
}

/** Explicit metadata-read lifetime. Every statement still executes; only the
 * exact pool/tenant/Object Security connection context is reused. No transaction,
 * result or authority cache is created. Expired continuations use fresh clients.
 */
export async function withPostgresTenantQueryContext<T>(
  pool: pg.Pool,
  scope: PostgresTenantSecurityScope,
  task: () => Promise<T>
): Promise<T> {
  const capturedScope: PostgresTenantSecurityScope = {
    ...platformTenantScope(scope),
    ...(scope.security !== undefined ? {security: structuredClone(scope.security)} : {}),
    ...(scope.sourceSecurity !== undefined ? {sourceSecurity: structuredClone(scope.sourceSecurity)} : {}),
    ...(scope.linkedSecurity !== undefined ? {linkedSecurity: structuredClone(scope.linkedSecurity)} : {})
  };
  const identity = tenantQueryContextIdentity(capturedScope);
  const current = currentTenantQueryContext(pool, capturedScope);
  if (current) return runTenantQueryContext({pool, client: current.client, identity,
    phase: "open", pending: new Set(), parent: current}, task);
  return withPostgresTenantClient(pool, capturedScope, client => runTenantQueryContext({
    pool, client, identity, phase: "open", pending: new Set()
  }, task));
}

/** Reuse one repeatable-read snapshot across tenant-scoped repository calls. */
export function withPostgresTenantSnapshotQueryContext<T>(
  pool: pg.Pool,
  scope: PostgresTenantSecurityScope,
  timeoutMs: number,
  read: () => Promise<T>
): Promise<T> {
  const identity = tenantQueryContextIdentity(scope);
  return withPostgresTenantReadSnapshot(pool, scope, timeoutMs, (client) =>
    runTenantQueryContext({ pool, client, identity, phase: "open", pending: new Set() }, read)
  );
}

function queryInTenantContext<T extends pg.QueryResultRow>(
  context: PostgresTenantQueryContext, sql: string, params: unknown[]
): Promise<pg.QueryResult<T>> {
  const pending = Promise.resolve().then(() => context.client.query<T>(sql, params));
  const owners: PostgresTenantQueryContext[] = [];
  for (let owner: PostgresTenantQueryContext | undefined = context; owner; owner = owner.parent) {
    owner.pending.add(pending); owners.push(owner);
  }
  const settled = () => {for (const owner of owners) owner.pending.delete(pending);};
  void pending.then(settled, settled);
  return pending;
}

export async function queryPostgresTenant<T extends pg.QueryResultRow = pg.QueryResultRow>(
  pool: pg.Pool,
  scope: PostgresTenantSecurityScope,
  sql: string,
  params: unknown[] = []
): Promise<pg.QueryResult<T>> {
  const context = currentTenantQueryContext(pool, scope);
  if (context) return queryInTenantContext<T>(context, sql, params);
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
  const evidencePlans = securedPlans.map(plan => plan.recordEvidence).filter(value => value !== undefined);
  const recordEvidence = evidencePlans[0];
  for (const evidence of evidencePlans.slice(1)) {
    if (serializedObjectSecurityContext(evidence, "source evidence") !== serializedObjectSecurityContext(recordEvidence, "source evidence"))
      throw new Error("Linked Object-security plans must share the same source evidence");
  }
  for (const plan of securedPlans) {
    for (const objectType of plan.objectTypes) {
      const existing = objectTypes.get(objectType.id);
      if (existing && serializedObjectSecurityContext(existing, "Object contract") !== serializedObjectSecurityContext(objectType, "Object contract")) {
        const previous = existing as unknown as Record<string, unknown>, next = objectType as unknown as Record<string, unknown>;
        const fields = [...new Set([...Object.keys(previous), ...Object.keys(next)])]
          .filter(key => serializedObjectSecurityContext(previous[key] ?? null, "previous Object field")
            !== serializedObjectSecurityContext(next[key] ?? null, "next Object field"));
        throw new Error(`Linked Object-security plans contain conflicting Object contracts: ${objectType.id} (${fields.join(", ") || "key order"})`);
      }
      objectTypes.set(objectType.id, objectType);
    }
  }
  return serializedObjectSecurityContext({
    kind: "object_security",
    principal,
    ...(recordEvidence ? { recordEvidence } : {}),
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
