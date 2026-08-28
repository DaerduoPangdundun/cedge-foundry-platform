import type {
  DataConnectionAgent,
  DataConnectionConnectorDiscoverSourcesResponse,
  DataConnectionConnectorInspectSchemaResponse,
  DataConnectionConnectorManifest,
  DataConnectionConnectorPlanSyncResponse,
  DataConnectionConnectorPreviewRecordsResponse,
  DataConnectionConnectorRequest,
  DataConnectionConnectorResponse,
  DataConnectionConnectorRunSyncResponse,
  DataConnectionConnectorTestConnectionResponse,
  DataConnectionConnectorWriteBackResponse,
  DataConnectionRegistryResponse,
  DataConnectionSource,
  DataConnectionSourceType,
  DataConnectionStatus,
  DataConnectionSync,
  DataConnectionWebhook
} from "#shared/data-connection";
import { dataConnectionConnectorUsesLegacyAgentWorker } from "#shared/data-connection";
import type {
  DataConnectionConnectorAdapter,
  DataConnectionConnectorCatalog,
  DataConnectionConnectorExecutionOptions
} from "./adapter.js";
import { withConnectorTransactionCapabilities } from "./transaction_capability.js";

export type ConnectorServiceDispatch = (
  request: DataConnectionConnectorRequest,
  options?: DataConnectionConnectorExecutionOptions
) => Promise<DataConnectionConnectorResponse> | DataConnectionConnectorResponse;

export interface ConnectorServiceClientAdapterOptions {
  manifest: DataConnectionConnectorManifest;
  capabilityContracts?: DataConnectionSourceType["capabilityContracts"];
  dispatch: ConnectorServiceDispatch;
  catalog?: DataConnectionConnectorCatalog | (() => Promise<DataConnectionConnectorCatalog> | DataConnectionConnectorCatalog);
}

export function createConnectorServiceClientAdapter(
  options: ConnectorServiceClientAdapterOptions
): DataConnectionConnectorAdapter {
  const dispatch = options.dispatch;
  const adapter: DataConnectionConnectorAdapter = {
    manifest: options.manifest,
    ...(options.capabilityContracts ? { capabilityContracts: options.capabilityContracts } : {}),
    catalog: () => materializeCatalog(options),
    testConnection: async (request, executionOptions) => await dispatch({
      ...request,
      connectorId: options.manifest.id,
      sourceTypeId: options.manifest.sourceTypeId,
      operation: "testConnection"
    }, executionOptions) as DataConnectionConnectorTestConnectionResponse,
    discoverSources: async (request, executionOptions) => await dispatch({
      ...request,
      connectorId: options.manifest.id,
      sourceTypeId: options.manifest.sourceTypeId,
      operation: "discoverSources"
    }, executionOptions) as DataConnectionConnectorDiscoverSourcesResponse,
    inspectSchema: async (request, executionOptions) => await dispatch({
      ...request,
      connectorId: options.manifest.id,
      sourceTypeId: options.manifest.sourceTypeId,
      operation: "inspectSchema"
    }, executionOptions) as DataConnectionConnectorInspectSchemaResponse,
    previewRecords: async (request, executionOptions) => await dispatch({
      ...request,
      connectorId: options.manifest.id,
      sourceTypeId: options.manifest.sourceTypeId,
      operation: "previewRecords"
    }, executionOptions) as DataConnectionConnectorPreviewRecordsResponse,
    sync: options.manifest.operations.includes("planSync") || options.manifest.operations.includes("runSync") ? {
      plan: options.manifest.operations.includes("planSync")
        ? async (request, executionOptions) => await dispatch({
          ...request,
          connectorId: options.manifest.id,
          sourceTypeId: options.manifest.sourceTypeId,
          operation: "planSync"
        }, executionOptions) as DataConnectionConnectorPlanSyncResponse
        : undefined,
      run: options.manifest.operations.includes("runSync")
        ? async (request, executionOptions) => {
          if (options.manifest.runtime.artifactTransport !== "platform_blob_ndjson_v1") {
            throw new Error(
              `Connector service ${options.manifest.id} runSync is blocked until it declares the platform_blob_ndjson_v1 streaming artifact transport.`
            );
          }
          const response = await dispatch({
            ...request,
            connectorId: options.manifest.id,
            sourceTypeId: options.manifest.sourceTypeId,
            operation: "runSync"
          }, executionOptions) as DataConnectionConnectorRunSyncResponse;
          assertReferenceBackedConnectorServiceSync(response);
          return response;
        }
        : undefined
    } : undefined,
    writeback: options.manifest.operations.includes("writeBackRecords") ? {
      execute: async (request, executionOptions) => await dispatch({
        ...request,
        connectorId: options.manifest.id,
        sourceTypeId: options.manifest.sourceTypeId,
        operation: "writeBackRecords"
      }, executionOptions) as DataConnectionConnectorWriteBackResponse
    } : undefined
  };
  return withConnectorTransactionCapabilities(adapter, options.capabilityContracts);
}

function assertReferenceBackedConnectorServiceSync(response: DataConnectionConnectorRunSyncResponse): void {
  for (const run of response.runs) {
    for (const artifact of run.artifacts ?? []) {
      if (
        artifact.rows !== undefined
        || artifact.rowKeys !== undefined
        || artifact.changeOperations !== undefined
      ) {
        throw new Error(
          `Connector service ${response.connectorId} returned retired inline row data in artifact ${artifact.artifactId}; runSync artifacts must be reference-backed streams.`
        );
      }
      const rowBearing = artifact.kind === "sample_table"
        || artifact.kind === "snapshot_table"
        || artifact.kind === "change_events";
      if (rowBearing && (artifact.rowCount ?? run.rows ?? 0) > 0 && !artifact.rowDataReference) {
        throw new Error(
          `Connector service ${response.connectorId} returned row-bearing artifact ${artifact.artifactId} without a streaming row reference.`
        );
      }
      const reference = artifact.rowDataReference;
      if (!reference) continue;
      if (
        reference.kind !== "platform_blob_ndjson_rows"
        || reference.version !== 1
        || !reference.blobRef.trim()
        || !/^[a-f0-9]{64}$/u.test(reference.sha256)
        || !Number.isSafeInteger(reference.sizeBytes)
        || reference.sizeBytes < 0
        || !Number.isSafeInteger(reference.rowCount)
        || reference.rowCount < 0
        || reference.rowCount !== artifact.rowCount
      ) {
        throw new Error(
          `Connector service ${response.connectorId} returned invalid streaming evidence for artifact ${artifact.artifactId}.`
        );
      }
    }
  }
}

async function materializeCatalog(options: ConnectorServiceClientAdapterOptions): Promise<DataConnectionConnectorCatalog> {
  const catalog = typeof options.catalog === "function"
    ? cloneCatalog(await options.catalog())
    : options.catalog
      ? cloneCatalog(options.catalog)
      : emptyConnectorServiceCatalog(options.manifest);
  return connectorServiceStreamingReadiness(options.manifest, catalog);
}

function connectorServiceStreamingReadiness(
  manifest: DataConnectionConnectorManifest,
  catalog: DataConnectionConnectorCatalog
): DataConnectionConnectorCatalog {
  if (!manifest.operations.includes("runSync") || manifest.runtime.artifactTransport === "platform_blob_ndjson_v1") {
    return catalog;
  }
  const blocker = "Connector runSync is blocked until the service migrates to platform_blob_ndjson_v1 streaming artifacts.";
  return {
    ...catalog,
    sourceTypes: catalog.sourceTypes.map((sourceType) => sourceType.id === manifest.sourceTypeId
      ? { ...sourceType, status: "experimental" }
      : sourceType),
    sources: catalog.sources.map((source) => source.kind === manifest.sourceTypeId
      ? {
        ...source,
        status: "blocked",
        health: {
          ...source.health,
          diagnostics: [...source.health.diagnostics, blocker]
        }
      }
      : source),
    syncs: catalog.syncs.map((sync) => ({
      ...sync,
      status: "blocked",
      blockers: [...new Set([...sync.blockers, blocker])]
    }))
  };
}

function cloneCatalog(catalog: DataConnectionConnectorCatalog): DataConnectionConnectorCatalog {
  return {
    sourceTypes: [...catalog.sourceTypes],
    sources: [...catalog.sources],
    syncs: [...catalog.syncs],
    agents: [...catalog.agents],
    webhooks: [...catalog.webhooks],
    governance: {
      credentialStorage: catalog.governance.credentialStorage,
      writebackPolicy: catalog.governance.writebackPolicy,
      audit: [...catalog.governance.audit]
    }
  };
}

function emptyConnectorServiceCatalog(manifest: DataConnectionConnectorManifest): DataConnectionConnectorCatalog {
  return {
    sourceTypes: [sourceTypeFromManifest(manifest)],
    sources: [] satisfies DataConnectionSource[],
    syncs: [] satisfies DataConnectionSync[],
    agents: dataConnectionConnectorUsesLegacyAgentWorker(manifest) ? [agentFromManifest(manifest)] : [],
    webhooks: [] satisfies DataConnectionWebhook[],
    governance: governanceFromManifest(manifest)
  };
}

function sourceTypeFromManifest(manifest: DataConnectionConnectorManifest): DataConnectionSourceType {
  const manifestFields = manifest.configSchema?.fields.map((field) => ({
    key: field.name,
    label: field.label,
    type: field.type,
    required: field.required,
    ...(field.description ? { description: field.description } : {}),
    ...(field.options ? { options: [...field.options] } : {})
  })) ?? [];
  const legacyAgentWorker = dataConnectionConnectorUsesLegacyAgentWorker(manifest);
  const workerType = manifest.runtime.worker?.type ?? (legacyAgentWorker ? "agent_worker" : "foundry_worker");
  const egressSupport = manifest.runtime.network?.egress
    ?? (legacyAgentWorker ? ["agent_proxy" as const] : ["direct_egress" as const]);
  const connectionModes: Array<"direct" | "agent"> = [
    ...(egressSupport.includes("direct_egress") ? ["direct" as const] : []),
    ...(egressSupport.includes("agent_proxy") ? ["agent" as const] : [])
  ];
  return {
    id: manifest.sourceTypeId,
    name: manifest.name,
    family: manifest.family,
    protocol: manifest.protocol,
    status: manifest.status,
    description: `${manifest.vendor} ${legacyAgentWorker ? "legacy Agent worker" : "Foundry worker"} connector runtime.`,
    icon: "cube",
    capabilities: [...manifest.capabilities],
    workerSupport: [workerType],
    egressSupport: [...egressSupport],
    setupRequirements: manifest.auth.fields.map((field) => field.label),
    configuration: {
      version: manifest.configSchema?.version ?? "1",
      connectionModes,
      defaultConnectionMode: connectionModes.includes("direct") ? "direct" : "agent",
      fields: manifestFields,
      credentialModes: [{
        id: manifest.auth.mode,
        label: manifest.auth.mode,
        fields: manifest.auth.fields.map((field) => ({
          key: field.name,
          label: field.label,
          type: field.secret ? "secret" : "string",
          required: field.required,
          ...(field.description ? { description: field.description } : {})
        }))
      }]
    }
  };
}

function statusFromManifest(manifest: DataConnectionConnectorManifest): DataConnectionStatus {
  return manifest.status === "generally_available" ? "ready" : manifest.status === "planned" ? "planned" : "partial";
}

function agentFromManifest(manifest: DataConnectionConnectorManifest): DataConnectionAgent {
  return {
    id: `agent-${manifest.id}`,
    sourceId: manifest.sourceTypeId,
    name: `${manifest.name} connector service`,
    runtime: "planned_external_agent",
    status: statusFromManifest(manifest),
    host: manifest.runtime.serviceName ?? manifest.runtime.adapterId,
    capabilities: [...manifest.capabilities],
    diagnostics: manifest.runtime.notes ?? []
  };
}

function governanceFromManifest(manifest: DataConnectionConnectorManifest): DataConnectionRegistryResponse["governance"] {
  return {
    credentialStorage: manifest.auth.secretRefRequired
      ? "Connector service resolves secrets through platform secret references."
      : "Connector service does not require platform secrets.",
    writebackPolicy: manifest.governance.writebackPolicy,
    audit: [...manifest.governance.auditEvents]
  };
}
