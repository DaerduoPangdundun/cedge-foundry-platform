import type {
  DataConnectionRegistryResponse,
  DataConnectionStatus
} from "#shared/data-connection";
import {
  applyDataConnectionConfig,
  type LoadedDataConnectionConfig
} from "../config/config.js";
import type { DataConnectionConnectorCatalog } from "../connectors/adapter.js";
import { buildDataConnectionSourceInstances } from "../sync/lineage.js";
import { DATA_CONNECTION_VERSION } from "../storage/paths.js";
import { dataConnectionSourceWithProjectBindings } from "../scope/project_bindings.js";
import { materializeDataConnectionRegistrySyncs } from "../sync/materialization.js";

export interface BuildDataConnectionRegistryOptions {
  catalog: DataConnectionConnectorCatalog;
  loadedConfig: LoadedDataConnectionConfig;
  generatedAt?: string;
  version?: string;
  extraGaps?: string[];
  extraNextActions?: string[];
  syncSchedulerEnabled?: boolean;
  credentialVaultEnabled?: boolean;
}

function countStatuses(items: Array<{ status: DataConnectionStatus }>): DataConnectionRegistryResponse["summary"] {
  const ready = items.filter((item) => item.status === "ready").length;
  const partial = items.filter((item) => item.status === "partial").length;
  const blocked = items.filter((item) => item.status === "blocked").length;
  const planned = items.filter((item) => item.status === "planned").length;
  return {
    sources: 0,
    syncs: 0,
    agents: 0,
    webhooks: 0,
    ready,
    partial,
    blocked,
    planned
  };
}

function hasGovernedOutboundWebhookExecution(catalog: Pick<DataConnectionConnectorCatalog, "webhooks">): boolean {
  return catalog.webhooks.some((webhook) => webhook.direction === "outbound" && Boolean(webhook.execution));
}

export function buildDataConnectionRegistryFromCatalog(
  options: BuildDataConnectionRegistryOptions
): DataConnectionRegistryResponse {
  const {
    catalog,
    loadedConfig,
    generatedAt = new Date().toISOString(),
    version = DATA_CONNECTION_VERSION,
    extraGaps = [],
    extraNextActions = [],
    syncSchedulerEnabled = false,
    credentialVaultEnabled = false
  } = options;
  const configured = applyDataConnectionConfig(
    loadedConfig,
    catalog.sourceTypes,
    catalog.sources,
    catalog.syncs,
    catalog.agents,
    catalog.webhooks,
    catalog.governance
  );
  const sources = configured.sources.map(dataConnectionSourceWithProjectBindings);
  const syncs = materializeDataConnectionRegistrySyncs({
    sources,
    sourceTypes: configured.sourceTypes
  }, configured.syncs);
  const allStatusItems = [...sources, ...syncs, ...configured.agents, ...configured.webhooks];
  const summary = countStatuses(allStatusItems);
  summary.sources = sources.length;
  summary.syncs = syncs.length;
  summary.agents = configured.agents.length;
  summary.webhooks = configured.webhooks.length;

  const gaps = [
    ...(!configured.configuration.validation.ok ? configured.configuration.validation.errors : []),
    ...(!credentialVaultEnabled ? ["No credential vault or per-source secret rotation model exists yet."] : []),
    ...(!syncSchedulerEnabled ? ["No scheduler exists for recurring syncs; current syncs run on demand through tools or scripts."] : []),
    ...(!hasGovernedOutboundWebhookExecution(configured) ? ["No governed outbound HTTP webhook execution policy is configured."] : []),
    ...extraGaps,
    ...configured.configGaps
  ];

  const response: DataConnectionRegistryResponse = {
    ok: configured.configuration.validation.ok && (summary.blocked === 0 || summary.ready > 0),
    kind: "data_connection_registry",
    generatedAt,
    version,
    summary,
    sources,
    sourceInstances: [],
    sourceTypes: configured.sourceTypes,
    syncs,
    agents: configured.agents,
    webhooks: configured.webhooks,
    configuration: configured.configuration,
    governance: configured.governance,
    gaps,
    nextActions: [
      ...configured.nextActions,
      ...(!configured.configuration.review?.changeTicket ? ["Add changeTicket and owner review metadata before publishing Data Connection overlays."] : []),
      "Promote source creation/editing into Foundry Config drafts before any production use.",
      "Add source-scoped health checks and last-run records for each sync.",
      ...(!credentialVaultEnabled ? ["Wire Data Connection source credentials into the platform secret store and rotation policy."] : []),
      ...(!syncSchedulerEnabled ? ["Implement a scheduler or explicit job queue for repeatable sync runs."] : []),
      ...(!hasGovernedOutboundWebhookExecution(configured) ? ["Configure governed outbound webhook execution policies with schema validation and rate limits."] : []),
      ...extraNextActions
    ]
  };
  response.sourceInstances = buildDataConnectionSourceInstances(response);
  return response;
}
