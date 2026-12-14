import type { DataConnectionConnectorCatalog } from "../adapter.js";
import { connectorCatalogSyncBlockers, type ConnectorCatalogHealth } from "../connector_adapter_helpers.js";
import type { S3HealthProbe } from "./s3_connector_client.js";
import {
  S3_AGENT_ID,
  S3_ICON_URL,
  S3_SOURCE_ID,
  S3_SYNC_ID,
  type S3SourceConfig
} from "./s3_connector_config.js";
import { publicRuntimeEndpoint } from "../../catalog/public_connection_metadata.js";

export function s3DataConnectionConnectorCatalog(
  generatedAt: string,
  config: S3SourceConfig,
  health: ConnectorCatalogHealth<S3HealthProbe>
): DataConnectionConnectorCatalog {
  const blockers = connectorCatalogSyncBlockers(health);
  const endpoint = publicRuntimeEndpoint(config.publicEndpoint);
  return {
    sourceTypes: [],
    sources: [
      {
        id: S3_SOURCE_ID,
        name: "S3-compatible Object Storage",
        kind: "amazon-s3",
        status: health.status,
        runtime: "s3_client",
        system: "S3-compatible Object Storage",
        description: "S3-compatible object storage connector for bucket health, prefix listing, and text object previews.",
        owner: "platform",
        authMode: config.authMode,
        codeImport: {
          apiName: "s3ObjectStorage",
          allowImport: true,
          allowPipelineImport: true,
          enableExports: true,
          certificateChainConfigured: true
        },
        endpoint,
        iconUrl: S3_ICON_URL,
        ontologyDataSources: ["local-platform"],
        capabilities: ["bucket discovery", "prefix listing", "object preview", "file sync", "use in code"],
        syncIds: [S3_SYNC_ID],
        agentIds: [S3_AGENT_ID],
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
        id: S3_SYNC_ID,
        sourceId: S3_SOURCE_ID,
        name: "S3 object preview",
        mode: "batch",
        status: health.status,
        target: "Data Connection object inventory and preview snapshots",
        description: "Read-only S3-compatible prefix inspection for Data Connection source preview and lineage audit.",
        schedule: "On demand",
        rows: health.rowCount,
        lastRunAt: health.status === "ready" ? generatedAt : undefined,
        tools: ["s3.headBucket", "s3.listObjectsV2", "s3.getObjectRange"],
        blockers
      }
    ],
    agents: [
      {
        id: S3_AGENT_ID,
        sourceId: S3_SOURCE_ID,
        name: "S3 Node client",
        runtime: "node_api",
        status: health.status,
        host: endpoint ?? "not configured",
        capabilities: ["HeadBucket", "ListObjectsV2", "GetObject range preview"],
        diagnostics: health.diagnostics
      }
    ],
    webhooks: [],
    governance: {
      credentialStorage: "S3 credentials must stay in runtime environment variables; registry responses only expose endpoint, bucket, and prefix metadata.",
      writebackPolicy: "Browsing and preview remain read-only. Export-enabled Sources may receive governed Parquet snapshots from Pipeline Virtual Table outputs; arbitrary mutations are not exposed.",
      audit: ["Data Connection sync runs and snapshots", "Pipeline Virtual Table publications are recorded in deployment and project-resource metadata"]
    }
  };
}
