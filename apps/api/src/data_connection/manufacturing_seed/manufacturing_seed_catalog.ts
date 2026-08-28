import type {
  DataConnectionAgent,
  DataConnectionRegistryResponse,
  DataConnectionSource,
  DataConnectionSync,
  DataConnectionWebhook
} from "#shared/data-connection";
import type { DataConnectionConnectorCatalog } from "../connectors/adapter.js";
import {
  MANUFACTURING_SEED_AGENT_ID,
  manufacturingSeedSourceType,
  type ManufacturingSourceDefinition
} from "./manufacturing_seed_definitions.js";
import {
  manufacturingSeedFileExists,
  readManufacturingSeedSourceRows
} from "./manufacturing_seed_store.js";
import { publicSampleEndpoint } from "../catalog/public_connection_metadata.js";

function sourceHealth(fileExists: boolean, rowCount: number, generatedAt: string) {
  return {
    configured: fileExists,
    lastCheckedAt: generatedAt,
    summary: fileExists
      ? `${rowCount} sample rows available.`
      : "Manufacturing sample dataset is missing.",
    diagnostics: fileExists
      ? ["Synthetic sample data only; do not treat as customer production evidence."]
      : ["Regenerate the manufacturing sample dataset before using previews."]
  };
}

function sourceRecord(root: string, definition: ManufacturingSourceDefinition, generatedAt: string): DataConnectionSource {
  const context = readManufacturingSeedSourceRows(root, definition);
  return {
    id: definition.sourceId,
    name: definition.name,
    kind: "synthetic_seed",
    status: context.fileExists ? "ready" : "partial",
    runtime: "local_filesystem",
    system: definition.system,
    description: definition.description,
    owner: "Foundry Platform sample data",
    authMode: "none",
    endpoint: publicSampleEndpoint(context.filePath),
    ontologyDataSources: [definition.ontologyDataSourceId],
    capabilities: ["schema snapshot", "preview rows", "managed sample dataset", "production exception scenario"],
    syncIds: [definition.syncId],
    agentIds: [MANUFACTURING_SEED_AGENT_ID],
    webhookIds: [],
    health: sourceHealth(context.fileExists, context.rows.length, generatedAt)
  };
}

function syncRecord(root: string, definition: ManufacturingSourceDefinition): DataConnectionSync {
  const context = readManufacturingSeedSourceRows(root, definition);
  return {
    id: definition.syncId,
    sourceId: definition.sourceId,
    name: `${definition.system} sample import`,
    mode: "manual",
    status: context.fileExists ? "ready" : "partial",
    target: `${definition.ontologyDataSourceId} ontology data source`,
    description: `Exposes curated ${definition.system} sample rows as Data Connection schema and preview snapshots.`,
    schedule: "Manual refresh from managed sample dataset",
    rows: context.rows.length,
    lastRunAt: context.sampledAt,
    tools: ["Managed sample generator", `/api/data-connection/sources/${definition.sourceId}/preview`],
    blockers: context.fileExists ? [] : ["Manufacturing sample dataset is missing."]
  };
}

function agents(root: string, definitions: ManufacturingSourceDefinition[]): DataConnectionAgent[] {
  const generated = definitions.some((definition) => manufacturingSeedFileExists(root, definition));
  return [{
    id: MANUFACTURING_SEED_AGENT_ID,
    sourceId: definitions[0].sourceId,
    name: "Manufacturing sample reader",
    runtime: "node_api",
    status: generated ? "ready" : "partial",
    host: "Platform runtime",
    capabilities: ["read curated sample records", "publish schema snapshots", "publish masked previews"],
    diagnostics: generated ? [] : ["Regenerate the manufacturing sample dataset before using previews."]
  }];
}

function governance(): DataConnectionRegistryResponse["governance"] {
  return {
    credentialStorage: "No credentials. Manufacturing sample dataset reads curated seed records only.",
    writebackPolicy: "Read-only synthetic seed. Downstream manufacturing actions must use governed proposals.",
    audit: ["platform:data-connection", "manufacturing-sample-dataset"]
  };
}

export function manufacturingSeedDataConnectionConnectorCatalog(
  root: string,
  definitions: ManufacturingSourceDefinition[],
  generatedAt: string
): DataConnectionConnectorCatalog {
  return {
    sourceTypes: [manufacturingSeedSourceType()],
    sources: definitions.map((definition) => sourceRecord(root, definition, generatedAt)),
    syncs: definitions.map((definition) => syncRecord(root, definition)),
    agents: agents(root, definitions),
    webhooks: [] satisfies DataConnectionWebhook[],
    governance: governance()
  };
}
