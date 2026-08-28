import pg from "pg";
import type { AgentSessionRecord } from "#shared";
import type {
  AgentSessionListFilters,
  PersistedToolResultRecord,
  PlatformAgentSessionUpsertOperation,
  PlatformCoreAuditPersistence,
  PlatformToolResultUpsertOperation
} from "../../platform_core_audit_persistence.js";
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

export async function upsertPostgresAgentSession(
  client: pg.PoolClient,
  operation: PlatformAgentSessionUpsertOperation
): Promise<void> {
  const tenant = await setPostgresTenantContext(client, operation);
  const session = operation.session;
  await client.query(
    `insert into platform_agent_sessions
      (organization_id, space_id, namespace, session_id, project_id, resource_id, resource_type,
       mode, intent, risk_level, llm_used, evidence_count, payload, created_at)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13::jsonb, $14::timestamptz)
     on conflict (organization_id, space_id, namespace, session_id)
     do update set project_id = excluded.project_id,
                   resource_id = excluded.resource_id,
                   resource_type = excluded.resource_type,
                   mode = excluded.mode,
                   intent = excluded.intent,
                   risk_level = excluded.risk_level,
                   llm_used = excluded.llm_used,
                   evidence_count = excluded.evidence_count,
                   payload = excluded.payload,
                   created_at = excluded.created_at`,
    [
      tenant.organizationId,
      tenant.spaceId,
      operation.namespace,
      session.sessionId,
      session.projectId ?? null,
      session.resourceId ?? null,
      session.resourceType ?? null,
      session.mode,
      session.intent,
      session.riskLevel,
      Boolean(session.llmUsed),
      session.evidenceCount,
      serializedPostgresJsonbValue(session, { valueLabel: "Agent audit session" }).json,
      session.createdAt
    ]
  );
}

export async function upsertPostgresAgentSessions(
  client: pg.PoolClient,
  operations: PlatformAgentSessionUpsertOperation[]
): Promise<void> {
  for (const group of coreAuditOperationTenantGroups(operations)) {
    await setPostgresTenantContext(client, group[0]);
    for (const batch of serializedPostgresJsonbBatches(group, (operation) => {
    const tenant = platformTenantScope(operation);
    const session = operation.session;
    return {
      organization_id: tenant.organizationId,
      space_id: tenant.spaceId,
      namespace: operation.namespace,
      session_id: session.sessionId,
      project_id: session.projectId ?? null,
      resource_id: session.resourceId ?? null,
      resource_type: session.resourceType ?? null,
      mode: session.mode,
      intent: session.intent,
      risk_level: session.riskLevel,
      llm_used: Boolean(session.llmUsed),
      evidence_count: session.evidenceCount,
      payload: session,
      created_at: session.createdAt
    };
    }, { rowLabel: (row) => row.session_id })) {
      await client.query(
      `insert into platform_agent_sessions
        (organization_id, space_id, namespace, session_id, project_id, resource_id, resource_type,
         mode, intent, risk_level, llm_used, evidence_count, payload, created_at)
       select rows.organization_id, rows.space_id, rows.namespace, rows.session_id, rows.project_id, rows.resource_id,
              rows.resource_type, rows.mode, rows.intent, rows.risk_level, rows.llm_used, rows.evidence_count,
              rows.payload, rows.created_at::timestamptz
       from jsonb_to_recordset($1::jsonb) as rows(
         organization_id text,
         space_id text,
         namespace text,
         session_id text,
         project_id text,
         resource_id text,
         resource_type text,
         mode text,
         intent text,
         risk_level text,
         llm_used boolean,
         evidence_count integer,
         payload jsonb,
         created_at text
       )
       on conflict (organization_id, space_id, namespace, session_id)
       do update set project_id = excluded.project_id,
                     resource_id = excluded.resource_id,
                     resource_type = excluded.resource_type,
                     mode = excluded.mode,
                     intent = excluded.intent,
                     risk_level = excluded.risk_level,
                     llm_used = excluded.llm_used,
                     evidence_count = excluded.evidence_count,
                     payload = excluded.payload,
                     created_at = excluded.created_at`,
        [batch.json]
      );
    }
  }
}

export async function upsertPostgresToolResult(
  client: pg.PoolClient,
  operation: PlatformToolResultUpsertOperation
): Promise<void> {
  const tenant = await setPostgresTenantContext(client, operation);
  const result = operation.result;
  await client.query(
    `insert into platform_tool_results
      (organization_id, space_id, namespace, result_id, project_id, resource_id, resource_type,
       tool_name, toolbox_id, bytes, sha256, payload, created_at)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb, $13::timestamptz)
     on conflict (organization_id, space_id, namespace, result_id)
     do update set project_id = excluded.project_id,
                   resource_id = excluded.resource_id,
                   resource_type = excluded.resource_type,
                   tool_name = excluded.tool_name,
                   toolbox_id = excluded.toolbox_id,
                   bytes = excluded.bytes,
                   sha256 = excluded.sha256,
                   payload = excluded.payload,
                   created_at = excluded.created_at`,
    [
      tenant.organizationId,
      tenant.spaceId,
      operation.namespace,
      result.resultId,
      result.projectId ?? null,
      result.resourceId ?? null,
      result.resourceType ?? null,
      result.tool.name,
      result.tool.toolboxId ?? null,
      result.bytes,
      result.sha256,
      serializedPostgresJsonbValue(result, { valueLabel: "tool result" }).json,
      result.createdAt
    ]
  );
}

export async function upsertPostgresToolResults(
  client: pg.PoolClient,
  operations: PlatformToolResultUpsertOperation[]
): Promise<void> {
  for (const group of coreAuditOperationTenantGroups(operations)) {
    await setPostgresTenantContext(client, group[0]);
    for (const batch of serializedPostgresJsonbBatches(group, (operation) => {
    const tenant = platformTenantScope(operation);
    const result = operation.result;
    return {
      organization_id: tenant.organizationId,
      space_id: tenant.spaceId,
      namespace: operation.namespace,
      result_id: result.resultId,
      project_id: result.projectId ?? null,
      resource_id: result.resourceId ?? null,
      resource_type: result.resourceType ?? null,
      tool_name: result.tool.name,
      toolbox_id: result.tool.toolboxId ?? null,
      bytes: result.bytes,
      sha256: result.sha256,
      payload: result,
      created_at: result.createdAt
    };
    }, { maxRows: 1000, rowLabel: (row) => row.result_id })) {
      await client.query(
      `insert into platform_tool_results
        (organization_id, space_id, namespace, result_id, project_id, resource_id, resource_type,
         tool_name, toolbox_id, bytes, sha256, payload, created_at)
       select rows.organization_id, rows.space_id, rows.namespace, rows.result_id, rows.project_id, rows.resource_id,
              rows.resource_type, rows.tool_name, rows.toolbox_id, rows.bytes, rows.sha256, rows.payload,
              rows.created_at::timestamptz
       from jsonb_to_recordset($1::jsonb) as rows(
         organization_id text,
         space_id text,
         namespace text,
         result_id text,
         project_id text,
         resource_id text,
         resource_type text,
         tool_name text,
         toolbox_id text,
         bytes integer,
         sha256 text,
         payload jsonb,
         created_at text
       )
       on conflict (organization_id, space_id, namespace, result_id)
       do update set project_id = excluded.project_id,
                     resource_id = excluded.resource_id,
                     resource_type = excluded.resource_type,
                     tool_name = excluded.tool_name,
                     toolbox_id = excluded.toolbox_id,
                     bytes = excluded.bytes,
                     sha256 = excluded.sha256,
                     payload = excluded.payload,
                     created_at = excluded.created_at`,
        [batch.json]
      );
    }
  }
}

function coreAuditOperationTenantGroups<T extends PlatformTenantScope>(operations: T[]): T[][] {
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

export class PostgresPlatformCoreAuditPersistence implements PlatformCoreAuditPersistence {
  constructor(
    private readonly pool: pg.Pool,
    private readonly ready: () => Promise<void>
  ) {}

  async listAgentSessions(
    namespace: string,
    limit = 20,
    filters: AgentSessionListFilters = {}
  ): Promise<AgentSessionRecord[]> {
    await this.ready();
    const tenant = platformTenantScope(filters);
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, namespace];
    const where = ["organization_id = $1", "space_id = $2", "namespace = $3"];
    if (filters.projectId) {
      params.push(filters.projectId);
      where.push(`project_id = $${params.length}`);
    }
    if (filters.resourceId) {
      params.push(filters.resourceId);
      where.push(`resource_id = $${params.length}`);
    }
    if (filters.resourceType) {
      params.push(filters.resourceType);
      where.push(`resource_type = $${params.length}`);
    }
    params.push(boundedLimit(limit, 20, 500));
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select payload
       from platform_agent_sessions
       where ${where.join(" and ")}
       order by created_at desc, session_id desc
       limit $${params.length}`,
      params
    );
    return result.rows.map((row) => row.payload as AgentSessionRecord);
  }

  async getToolResult(
    namespace: string,
    resultId: string,
    tenantScope: PlatformTenantScope = {}
  ): Promise<PersistedToolResultRecord | null> {
    await this.ready();
    const tenant = platformTenantScope(tenantScope);
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select payload
       from platform_tool_results
       where organization_id = $1 and space_id = $2 and namespace = $3 and result_id = $4`,
      [tenant.organizationId, tenant.spaceId, namespace, resultId]
    );
    return (result.rows[0]?.payload as PersistedToolResultRecord | undefined) ?? null;
  }
}
