import type {
  DataConnectionCapabilityContract,
  DataConnectionConnectorPlanSyncRequest,
  DataConnectionConnectorPlanSyncResponse,
  DataConnectionConnectorRunSyncRequest,
  DataConnectionConnectorRunSyncResponse,
  DataConnectionSyncTransactionType
} from "#shared/data-connection";
import type { DataConnectionConnectorAdapter } from "./adapter.js";

const INGESTION_CAPABILITY_KINDS = new Set<DataConnectionCapabilityContract["kind"]>([
  "batch_sync",
  "cdc_sync",
  "streaming_sync",
  "iceberg_sync",
  "media_sync"
]);

export function connectorSupportedTransactionTypes(
  contracts: DataConnectionCapabilityContract[] | undefined
): DataConnectionSyncTransactionType[] {
  const advertised = Array.from(new Set(
    (contracts ?? [])
      .filter((contract) => contract.availability !== "planned" && INGESTION_CAPABILITY_KINDS.has(contract.kind))
      .flatMap((contract) => contract.transactionTypes ?? [])
  ));
  return advertised.length ? advertised : ["snapshot"];
}

export function connectorTransactionTypeBlocker(
  adapter: Pick<DataConnectionConnectorAdapter, "manifest" | "capabilityContracts">,
  transactionType: DataConnectionSyncTransactionType
): string | undefined {
  const supported = connectorSupportedTransactionTypes(adapter.capabilityContracts);
  if (supported.includes(transactionType)) return undefined;
  return `Connector ${adapter.manifest.name} does not support ${transactionType.toUpperCase()} transactions. Supported transaction types: ${supported.map((value) => value.toUpperCase()).join(", ")}.`;
}

export function withConnectorTransactionCapabilities(
  adapter: DataConnectionConnectorAdapter,
  capabilityContracts: DataConnectionCapabilityContract[] | undefined = adapter.capabilityContracts
): DataConnectionConnectorAdapter {
  const governedAdapter: DataConnectionConnectorAdapter = {
    ...adapter,
    ...(capabilityContracts ? { capabilityContracts } : {})
  };
  if (!adapter.sync) return governedAdapter;
  return {
    ...governedAdapter,
    sync: {
      plan: adapter.sync.plan
        ? async (request, executionOptions) => {
            const blocker = connectorTransactionTypeBlocker(
              governedAdapter,
              request.transactionType ?? "snapshot"
            );
            return blocker
              ? blockedConnectorPlan(adapter, request, blocker)
              : adapter.sync!.plan!(request, executionOptions);
          }
        : undefined,
      run: adapter.sync.run
        ? async (request, executionOptions) => {
            const blocker = connectorTransactionTypeBlocker(
              governedAdapter,
              request.transactionType ?? "snapshot"
            );
            return blocker
              ? blockedConnectorRun(adapter, request, blocker)
              : adapter.sync!.run!(request, executionOptions);
          }
        : undefined
    }
  };
}

function blockedConnectorPlan(
  adapter: DataConnectionConnectorAdapter,
  request: DataConnectionConnectorPlanSyncRequest,
  blocker: string
): DataConnectionConnectorPlanSyncResponse {
  const target = request.sourceId ?? adapter.sourceIds?.[0];
  return {
    ok: false,
    kind: "data_connection_connector_response",
    generatedAt: new Date().toISOString(),
    connectorId: request.connectorId,
    sourceTypeId: request.sourceTypeId,
    operation: "planSync",
    diagnostics: [{
      severity: "error",
      code: "connector.transaction_type_unsupported",
      message: blocker,
      ...(target ? { target } : {})
    }],
    plans: []
  };
}

function blockedConnectorRun(
  adapter: DataConnectionConnectorAdapter,
  request: DataConnectionConnectorRunSyncRequest,
  blocker: string
): DataConnectionConnectorRunSyncResponse {
  const generatedAt = new Date().toISOString();
  const sourceId = request.sourceId ?? adapter.sourceIds?.[0] ?? "unknown";
  const transactionType = request.transactionType ?? "snapshot";
  return {
    ok: false,
    kind: "data_connection_connector_response",
    generatedAt,
    connectorId: request.connectorId,
    sourceTypeId: request.sourceTypeId,
    operation: "runSync",
    diagnostics: [{
      severity: "error",
      code: "connector.transaction_type_unsupported",
      message: blocker,
      target: sourceId
    }],
    runs: request.syncIds.map((syncId) => ({
      runId: `${syncId}:transaction-blocked:${generatedAt}`,
      syncId,
      syncName: syncId,
      sourceId,
      sourceName: adapter.manifest.name,
      status: "blocked",
      mode: "batch",
      transactionType,
      target: "Connector transaction contract",
      dryRun: request.dryRun ?? true,
      rows: 0,
      startedAt: generatedAt,
      finishedAt: generatedAt,
      detail: blocker,
      blockers: [blocker],
      toolNames: [],
      artifacts: []
    }))
  };
}
