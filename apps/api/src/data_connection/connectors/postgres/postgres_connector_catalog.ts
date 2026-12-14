import type { DataConnectionConnectorCatalog } from "../adapter.js";
import { connectorCatalogSyncBlockers, type ConnectorCatalogHealth } from "../connector_adapter_helpers.js";
import type { PostgresHealthProbe } from "./postgres_connector_client.js";
import {
  POSTGRES_AGENT_ID,
  POSTGRES_ICON_URL,
  POSTGRES_SOURCE_ID,
  POSTGRES_SYNC_ID,
  type PostgresSourceConfig
} from "./postgres_connector_config.js";

export function postgresDataConnectionConnectorCatalog(
  generatedAt: string,
  config: PostgresSourceConfig,
  health: ConnectorCatalogHealth<PostgresHealthProbe>
): DataConnectionConnectorCatalog {
  if (!config.url || !config.publicEndpoint || !config.schema || !config.table) {
    return {
      sourceTypes: [],
      sources: [],
      syncs: [],
      agents: [],
      webhooks: [],
      governance: {
        credentialStorage: "PostgreSQL credentials must use the platform secret boundary.",
        writebackPolicy: "PostgreSQL connector is read-only.",
        audit: []
      }
    };
  }
  const blockers = connectorCatalogSyncBlockers(health);
  const endpoint = config.publicEndpoint;
  return {
    sourceTypes: [],
    sources: [
      {
        id: POSTGRES_SOURCE_ID,
        name: "PostgreSQL configured source",
        kind: "postgresql",
        status: health.status,
        runtime: "postgres_client",
        system: "PostgreSQL",
        description: "Generic PostgreSQL source connector for read-only table health, schema discovery, and masked previews.",
        owner: "platform",
        authMode: config.authMode,
        endpoint,
        iconUrl: POSTGRES_ICON_URL,
        ontologyDataSources: ["local-platform"],
        capabilities: ["table discovery", "schema snapshot", "preview", "use in code"],
        syncIds: [POSTGRES_SYNC_ID],
        agentIds: [POSTGRES_AGENT_ID],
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
        id: POSTGRES_SYNC_ID,
        sourceId: POSTGRES_SOURCE_ID,
        name: "PostgreSQL table preview",
        mode: "batch",
        status: health.status,
        target: "Data Connection schema and preview snapshots",
        description: "Read-only scoped table inspection for Data Connection source preview and lineage audit.",
        schedule: "On demand",
        rows: health.rowCount,
        lastRunAt: health.status === "ready" ? generatedAt : undefined,
        tools: ["postgres.ping", "postgres.information_schema", "postgres.preview"],
        blockers
      }
    ],
    agents: [
      {
        id: POSTGRES_AGENT_ID,
        sourceId: POSTGRES_SOURCE_ID,
        name: "PostgreSQL Node client",
        runtime: "node_api",
        status: health.status,
        host: endpoint,
        capabilities: ["SELECT", "information_schema", "COUNT", "LIMIT preview"],
        diagnostics: health.diagnostics
      }
    ],
    webhooks: [],
    governance: {
      credentialStorage: "PostgreSQL credentials must stay in runtime environment variables; registry responses only expose masked endpoint metadata.",
      writebackPolicy: "PostgreSQL connector is read-only. Mutating SQL is not exposed by Data Connection.",
      audit: ["Data Connection sync runs and snapshots"]
    }
  };
}
