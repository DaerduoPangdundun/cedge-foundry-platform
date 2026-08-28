import pg from "pg";
import type { DataConnectionConnectorAgentRecord } from "#shared/data-connection";
import type {
  DataConnectionConnectorAgentPage,
  DataConnectionConnectorAgentPageOptions,
  DataConnectionConnectorAgentPersistence,
  DataConnectionConnectorAgentUpsertOperation
} from "../../platform_persistence_extensions.js";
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

export async function upsertPostgresDataConnectionConnectorAgent(
  client: pg.PoolClient,
  operation: DataConnectionConnectorAgentUpsertOperation
): Promise<void> {
  const tenant = await setPostgresTenantContext(client, operation);
  const agent = operation.agent;
  await client.query(
    `insert into platform_data_connection_connector_agents
      (organization_id, space_id, namespace, agent_id, display_name, topology_mode, reachability, status,
       connector_ids, endpoint, tunnel_id, lease_expires_at, dispatch_mode, dispatch_egress_decision,
       registered_at, last_heartbeat_at, payload)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9::text[], $10, $11, $12::timestamptz, $13, $14,
             $15::timestamptz, $16::timestamptz, $17::jsonb)
     on conflict (organization_id, space_id, namespace, agent_id)
     do update set display_name = excluded.display_name,
                   topology_mode = excluded.topology_mode,
                   reachability = excluded.reachability,
                   status = excluded.status,
                   connector_ids = excluded.connector_ids,
                   endpoint = excluded.endpoint,
                   tunnel_id = excluded.tunnel_id,
                   lease_expires_at = excluded.lease_expires_at,
                   dispatch_mode = excluded.dispatch_mode,
                   dispatch_egress_decision = excluded.dispatch_egress_decision,
                   registered_at = excluded.registered_at,
                   last_heartbeat_at = excluded.last_heartbeat_at,
                   payload = excluded.payload`,
    [
      tenant.organizationId,
      tenant.spaceId,
      operation.namespace,
      agent.agentId,
      agent.displayName,
      agent.topologyMode,
      agent.reachability,
      agent.status,
      agent.connectorIds,
      agent.endpoint ?? null,
      agent.tunnelId ?? null,
      agent.lease?.expiresAt ?? null,
      agent.lease?.dispatchMode ?? null,
      agent.dispatchEgress?.decision ?? null,
      agent.registeredAt,
      agent.lastHeartbeatAt ?? null,
      serializedPostgresJsonbValue(agent, { valueLabel: "Connector Agent" }).json
    ]
  );
}

export async function upsertPostgresDataConnectionConnectorAgents(
  client: pg.PoolClient,
  operations: DataConnectionConnectorAgentUpsertOperation[]
): Promise<void> {
  const groups = new Map<string, DataConnectionConnectorAgentUpsertOperation[]>();
  for (const operation of operations) {
    const tenant = platformTenantScope(operation);
    const key = `${tenant.organizationId}\u0000${tenant.spaceId}`;
    const group = groups.get(key) ?? [];
    group.push(operation);
    groups.set(key, group);
  }
  for (const group of groups.values()) {
    await setPostgresTenantContext(client, group[0]);
    for (const batch of serializedPostgresJsonbBatches(group, (operation) => {
      const tenant = platformTenantScope(operation);
      const agent = operation.agent;
      return {
        organization_id: tenant.organizationId,
        space_id: tenant.spaceId,
        namespace: operation.namespace,
        agent_id: agent.agentId,
        display_name: agent.displayName,
        topology_mode: agent.topologyMode,
        reachability: agent.reachability,
        status: agent.status,
        connector_ids: agent.connectorIds,
        endpoint: agent.endpoint ?? null,
        tunnel_id: agent.tunnelId ?? null,
        lease_expires_at: agent.lease?.expiresAt ?? null,
        dispatch_mode: agent.lease?.dispatchMode ?? null,
        dispatch_egress_decision: agent.dispatchEgress?.decision ?? null,
        registered_at: agent.registeredAt,
        last_heartbeat_at: agent.lastHeartbeatAt ?? null,
        payload: agent
      };
    }, { rowLabel: (row) => row.agent_id })) {
      await client.query(
      `insert into platform_data_connection_connector_agents
        (organization_id, space_id, namespace, agent_id, display_name, topology_mode, reachability, status,
         connector_ids, endpoint, tunnel_id, lease_expires_at, dispatch_mode, dispatch_egress_decision,
         registered_at, last_heartbeat_at, payload)
       select rows.organization_id, rows.space_id, rows.namespace, rows.agent_id, rows.display_name,
              rows.topology_mode, rows.reachability, rows.status, rows.connector_ids, rows.endpoint, rows.tunnel_id,
              rows.lease_expires_at::timestamptz, rows.dispatch_mode, rows.dispatch_egress_decision,
              rows.registered_at::timestamptz, rows.last_heartbeat_at::timestamptz, rows.payload
       from jsonb_to_recordset($1::jsonb) as rows(
         organization_id text,
         space_id text,
         namespace text,
         agent_id text,
         display_name text,
         topology_mode text,
         reachability text,
         status text,
         connector_ids text[],
         endpoint text,
         tunnel_id text,
         lease_expires_at text,
         dispatch_mode text,
         dispatch_egress_decision text,
         registered_at text,
         last_heartbeat_at text,
         payload jsonb
       )
       on conflict (organization_id, space_id, namespace, agent_id)
       do update set display_name = excluded.display_name,
                     topology_mode = excluded.topology_mode,
                     reachability = excluded.reachability,
                     status = excluded.status,
                     connector_ids = excluded.connector_ids,
                     endpoint = excluded.endpoint,
                     tunnel_id = excluded.tunnel_id,
                     lease_expires_at = excluded.lease_expires_at,
                     dispatch_mode = excluded.dispatch_mode,
                     dispatch_egress_decision = excluded.dispatch_egress_decision,
                     registered_at = excluded.registered_at,
                     last_heartbeat_at = excluded.last_heartbeat_at,
                     payload = excluded.payload`,
        [batch.json]
      );
    }
  }
}

export class PostgresDataConnectionConnectorAgentPersistence implements DataConnectionConnectorAgentPersistence {
  constructor(
    private readonly pool: pg.Pool,
    private readonly ready: () => Promise<void>
  ) {}

  async getConnectorAgent(
    namespace: string,
    agentId: string,
    tenantScope: PlatformTenantScope = {}
  ): Promise<DataConnectionConnectorAgentRecord | null> {
    await this.ready();
    const tenant = platformTenantScope(tenantScope);
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select payload
       from platform_data_connection_connector_agents
       where organization_id = $1 and space_id = $2 and namespace = $3 and agent_id = $4
       limit 1`,
      [tenant.organizationId, tenant.spaceId, namespace, agentId]
    );
    return (result.rows[0]?.payload as DataConnectionConnectorAgentRecord | undefined) ?? null;
  }

  async listConnectorAgentsPage(
    namespace: string,
    options: DataConnectionConnectorAgentPageOptions = {}
  ): Promise<DataConnectionConnectorAgentPage> {
    await this.ready();
    const tenant = platformTenantScope(options);
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, namespace];
    const where = ["organization_id = $1", "space_id = $2", "namespace = $3"];
    if (options.cursor) {
      params.push(options.cursor.agentId);
      where.push(`agent_id > $${params.length}`);
    }
    const limit = boundedLimit(options.limit ?? 100, 20, 500);
    params.push(limit + 1);
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select payload, agent_id
       from platform_data_connection_connector_agents
       where ${where.join(" and ")}
       order by agent_id asc
       limit $${params.length}`,
      params
    );
    const rows = result.rows.slice(0, limit);
    const last = result.rows.length > limit ? rows.at(-1) : undefined;
    return {
      agents: rows.map((row) => row.payload as DataConnectionConnectorAgentRecord),
      ...(last ? { nextCursor: { agentId: String(last.agent_id) } } : {})
    };
  }

  async findDispatchableConnectorAgent(
    namespace: string,
    connectorId: string,
    generatedAt: string,
    tenantScope: PlatformTenantScope = {}
  ): Promise<DataConnectionConnectorAgentRecord | null> {
    await this.ready();
    const tenant = platformTenantScope(tenantScope);
    const result = await queryPostgresTenant(
      this.pool,
      tenant,
      `select payload
       from platform_data_connection_connector_agents
       where organization_id = $1
         and space_id = $2
         and namespace = $3
         and connector_ids @> array[$4]::text[]
         and status = 'ready'
         and reachability = 'platform_calls_agent'
         and topology_mode <> 'reverse_tunnel'
         and dispatch_mode = 'direct_http'
         and dispatch_egress_decision = 'allowed'
         and endpoint is not null
         and lease_expires_at > $5::timestamptz
       order by last_heartbeat_at desc nulls last, registered_at desc, agent_id asc
       limit 1`,
      [tenant.organizationId, tenant.spaceId, namespace, connectorId, generatedAt]
    );
    return (result.rows[0]?.payload as DataConnectionConnectorAgentRecord | undefined) ?? null;
  }
}
