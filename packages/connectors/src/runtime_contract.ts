import type {
  DataConnectionConnectorDiscoverSourcesRequest,
  DataConnectionConnectorDiscoverSourcesResponse,
  DataConnectionConnectorInspectSchemaRequest,
  DataConnectionConnectorInspectSchemaResponse,
  DataConnectionConnectorManifest,
  DataConnectionConnectorOperation,
  DataConnectionConnectorPlanSyncRequest,
  DataConnectionConnectorPlanSyncResponse,
  DataConnectionConnectorPreviewRecordsRequest,
  DataConnectionConnectorPreviewRecordsResponse,
  DataConnectionConnectorRunSyncRequest,
  DataConnectionConnectorRunSyncResponse,
  DataConnectionConnectorRuntimePlacement,
  DataConnectionConnectorTestConnectionRequest,
  DataConnectionConnectorTestConnectionResponse,
  DataConnectionConnectorWriteBackRequest,
  DataConnectionConnectorWriteBackResponse
} from "#shared/data-connection";
import type {
  DataConnectionSyncArtifactStreamRow
} from "#shared/data-connection";

export interface DataConnectionConnectorRunSyncStreamArtifact {
  artifactId: string;
  runId: string;
  rows: AsyncIterable<DataConnectionSyncArtifactStreamRow> | Iterable<DataConnectionSyncArtifactStreamRow>;
  /** Evidence that is available only after the row producer has completed successfully. */
  completionMetadata?: () => Record<string, string>;
}

export interface DataConnectionConnectorRunSyncStreamResult {
  artifacts: DataConnectionConnectorRunSyncStreamArtifact[];
  response: DataConnectionConnectorRunSyncResponse;
}

export interface DataConnectionConnectorRuntime {
  manifest: DataConnectionConnectorManifest;
  testConnection?(
    request: DataConnectionConnectorTestConnectionRequest
  ): Promise<DataConnectionConnectorTestConnectionResponse> | DataConnectionConnectorTestConnectionResponse;
  discoverSources?(
    request: DataConnectionConnectorDiscoverSourcesRequest
  ): Promise<DataConnectionConnectorDiscoverSourcesResponse> | DataConnectionConnectorDiscoverSourcesResponse;
  inspectSchema?(
    request: DataConnectionConnectorInspectSchemaRequest
  ): Promise<DataConnectionConnectorInspectSchemaResponse> | DataConnectionConnectorInspectSchemaResponse;
  previewRecords?(
    request: DataConnectionConnectorPreviewRecordsRequest
  ): Promise<DataConnectionConnectorPreviewRecordsResponse> | DataConnectionConnectorPreviewRecordsResponse;
  planSync?(
    request: DataConnectionConnectorPlanSyncRequest
  ): Promise<DataConnectionConnectorPlanSyncResponse> | DataConnectionConnectorPlanSyncResponse;
  runSyncStream?(
    request: DataConnectionConnectorRunSyncRequest,
    signal?: AbortSignal
  ): Promise<DataConnectionConnectorRunSyncStreamResult> | DataConnectionConnectorRunSyncStreamResult;
  writeBackRecords?(
    request: DataConnectionConnectorWriteBackRequest
  ): Promise<DataConnectionConnectorWriteBackResponse> | DataConnectionConnectorWriteBackResponse;
}

export interface ConnectorRuntimeValidationOptions {
  allowedPlacements?: DataConnectionConnectorRuntimePlacement[];
  requireDeclaredOperations?: boolean;
}

export interface ConnectorRuntimeContractValidation {
  ok: boolean;
  operations: DataConnectionConnectorOperation[];
  gaps: string[];
}

const OPERATION_METHODS: Record<DataConnectionConnectorOperation, keyof DataConnectionConnectorRuntime> = {
  testConnection: "testConnection",
  discoverSources: "discoverSources",
  inspectSchema: "inspectSchema",
  previewRecords: "previewRecords",
  planSync: "planSync",
  runSync: "runSyncStream",
  writeBackRecords: "writeBackRecords"
};

const DEFAULT_ALLOWED_PLACEMENTS: DataConnectionConnectorRuntimePlacement[] = [
  "connector_package",
  "connector_service",
  "external_runtime"
];

export function connectorRuntimeImplementedOperations(
  runtime: DataConnectionConnectorRuntime
): DataConnectionConnectorOperation[] {
  return (Object.keys(OPERATION_METHODS) as DataConnectionConnectorOperation[])
    .filter((operation) => typeof runtime[OPERATION_METHODS[operation]] === "function");
}

export function validateConnectorRuntimeContract(
  runtime: DataConnectionConnectorRuntime,
  options: ConnectorRuntimeValidationOptions = {}
): ConnectorRuntimeContractValidation {
  const gaps: string[] = [];
  const manifest = runtime.manifest;
  const operations = connectorRuntimeImplementedOperations(runtime);
  const implemented = new Set(operations);
  const allowedPlacements = options.allowedPlacements ?? DEFAULT_ALLOWED_PLACEMENTS;
  const requireDeclaredOperations = options.requireDeclaredOperations ?? true;

  if (!manifest.id.trim()) gaps.push("Connector manifest id is required.");
  if (!manifest.sourceTypeId.trim()) gaps.push(`Connector ${manifest.id || "unknown"} sourceTypeId is required.`);
  if (!allowedPlacements.includes(manifest.runtime.placement)) {
    gaps.push(
      `Connector ${manifest.id} runtime placement ${manifest.runtime.placement} is not allowed for heavy runtime packages.`
    );
  }
  if (runtime.runSyncStream && manifest.runtime.artifactTransport !== "platform_blob_ndjson_v1") {
    gaps.push(`Connector ${manifest.id} streaming runSync requires platform_blob_ndjson_v1 artifact transport.`);
  }
  if (manifest.runtime.artifactTransport === "platform_blob_ndjson_v1" && !runtime.runSyncStream) {
    gaps.push(`Connector ${manifest.id} declares platform_blob_ndjson_v1 without a streaming runSync implementation.`);
  }

  if (requireDeclaredOperations) {
    for (const operation of manifest.operations) {
      if (!implemented.has(operation)) {
        gaps.push(`Connector ${manifest.id} declares ${operation} but runtime does not implement it.`);
      }
    }
  }

  for (const operation of operations) {
    if (!manifest.operations.includes(operation)) {
      gaps.push(`Connector ${manifest.id} implements ${operation} but does not declare it in the manifest.`);
    }
  }

  return {
    ok: gaps.length === 0,
    operations,
    gaps
  };
}

export function connectorManifestFixture(
  patch: Partial<DataConnectionConnectorManifest> = {}
): DataConnectionConnectorManifest {
  return {
    id: "test.connector",
    sourceTypeId: "test-source",
    name: "Test connector",
    vendor: "Test",
    family: "Test",
    protocol: "fixture",
    version: "0.1.0",
    status: "experimental",
    capabilities: ["test_connection"],
    operations: ["testConnection"],
    auth: {
      mode: "none",
      secretRefRequired: false,
      fields: []
    },
    runtime: {
      placement: "connector_package",
      adapterId: "test.connector"
    },
    tags: ["test"],
    governance: {
      dataClassification: ["test"],
      networkPolicy: "fixture only",
      writebackPolicy: "read-only",
      auditEvents: ["connector.testConnection"]
    },
    ...patch
  };
}
