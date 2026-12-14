import type { DataConnectionConnectorCatalog } from "../adapter.js";
import { connectorCatalogSyncBlockers, type ConnectorCatalogHealth } from "../connector_adapter_helpers.js";
import type { RedisHealthProbe } from "./redis_connector_client.js";
import {
  REDIS_AGENT_ID,
  REDIS_ICON_URL,
  REDIS_SOURCE_ID,
  REDIS_SYNC_ID,
  type RedisSourceConfig
} from "./redis_connector_config.js";
import { publicRuntimeEndpoint } from "../../catalog/public_connection_metadata.js";

export function redisDataConnectionConnectorCatalog(
  generatedAt: string,
  config: RedisSourceConfig,
  health: ConnectorCatalogHealth<RedisHealthProbe>
): DataConnectionConnectorCatalog {
  const blockers = connectorCatalogSyncBlockers(health);
  const endpoint = publicRuntimeEndpoint(config.publicEndpoint);
  return {
    sourceTypes: [],
    sources: [
      {
        id: REDIS_SOURCE_ID,
        name: "Redis",
        kind: "redis",
        status: health.status,
        runtime: "redis_client",
        system: "Redis",
        description: "Generic Redis source connector for read-only keyspace discovery, health, schema, and preview snapshots.",
        owner: "platform",
        authMode: config.authMode,
        endpoint,
        iconUrl: REDIS_ICON_URL,
        ontologyDataSources: ["local-platform"],
        capabilities: ["keyspace scan", "schema snapshot", "preview", "use in code"],
        syncIds: [REDIS_SYNC_ID],
        agentIds: [REDIS_AGENT_ID],
        webhookIds: [],
        health: {
          configured: health.configured,
          lastCheckedAt: generatedAt,
          summary: health.summary,
          diagnostics: health.diagnostics
        }
      }
    ],
    syncs: [
      {
        id: REDIS_SYNC_ID,
        sourceId: REDIS_SOURCE_ID,
        name: "Redis keyspace preview",
        mode: "batch",
        status: health.status,
        target: "Data Connection schema and preview snapshots",
        description: "Read-only scan of scoped Redis keys for Data Connection source preview and lineage audit.",
        schedule: "On demand",
        rows: health.rowCount,
        lastRunAt: health.status === "ready" ? generatedAt : undefined,
        tools: ["redis.ping", "redis.dbsize", "redis.scan"],
        blockers
      }
    ],
    agents: [
      {
        id: REDIS_AGENT_ID,
        sourceId: REDIS_SOURCE_ID,
        name: "Redis Node client",
        runtime: "node_api",
        status: health.status,
        host: endpoint ?? "not configured",
        capabilities: ["PING", "DBSIZE", "SCAN", "TYPE", "TTL"],
        diagnostics: health.diagnostics
      }
    ],
    webhooks: [],
    governance: {
      credentialStorage: "Redis credentials must stay in runtime environment variables; registry responses only expose masked endpoint metadata.",
      writebackPolicy: "Redis connector is read-only. Mutating commands are not exposed by Data Connection.",
      audit: ["Data Connection sync runs and snapshots"]
    }
  };
}
