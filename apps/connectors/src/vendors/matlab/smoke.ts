import { pathToFileURL } from "node:url";
import type {
  DataConnectionConnectorDiscoverSourcesResponse,
  DataConnectionConnectorPreviewRecordsResponse,
  DataConnectionConnectorRunSyncResponse,
  DataConnectionConnectorTestConnectionResponse
} from "#shared/data-connection";
import { createConnectorServiceRuntime } from "../../service_dispatch.js";
import {
  createMatlabConnectorServiceRuntime,
  MATLAB_CONNECTOR_ID,
  MATLAB_SOURCE_TYPE_ID,
  MATLAB_WORKSPACE_SYNC_ID,
  matlabServiceConfigFromEnv
} from "./service.js";

export interface MatlabConnectorServiceSmokeOptions {
  variableName?: string;
  limit?: number;
  pythonBridgeUrl?: string;
  assumeRunning?: boolean;
}

export async function runMatlabConnectorServiceSmoke(
  options: MatlabConnectorServiceSmokeOptions = {}
): Promise<Record<string, unknown>> {
  const baseConfig = matlabServiceConfigFromEnv();
  const limit = positiveLimit(options.limit ?? baseConfig.previewLimit);
  const runtime = createConnectorServiceRuntime(createMatlabConnectorServiceRuntime({
    ...baseConfig,
    pythonBridgeUrl: options.pythonBridgeUrl ?? baseConfig.pythonBridgeUrl,
    assumeRunning: options.assumeRunning ?? baseConfig.assumeRunning,
    previewLimit: limit
  }));
  const variableName = options.variableName ?? "controllerGain";
  const testConnection = await runtime.dispatch({
    operation: "testConnection",
    connectorId: MATLAB_CONNECTOR_ID,
    sourceTypeId: MATLAB_SOURCE_TYPE_ID
  }) as DataConnectionConnectorTestConnectionResponse;
  const discovered = await runtime.dispatch({
    operation: "discoverSources",
    connectorId: MATLAB_CONNECTOR_ID,
    sourceTypeId: MATLAB_SOURCE_TYPE_ID,
    query: "workspace",
    limit: 20
  }) as DataConnectionConnectorDiscoverSourcesResponse;
  const workspace = await runtime.dispatch({
    operation: "previewRecords",
    connectorId: MATLAB_CONNECTOR_ID,
    sourceTypeId: MATLAB_SOURCE_TYPE_ID,
    objectRef: "workspace:",
    fieldNames: ["Name", "Class"],
    limit
  }) as DataConnectionConnectorPreviewRecordsResponse;
  const variable = await runtime.dispatch({
    operation: "previewRecords",
    connectorId: MATLAB_CONNECTOR_ID,
    sourceTypeId: MATLAB_SOURCE_TYPE_ID,
    objectRef: `workspace:${variableName}`,
    fieldNames: ["Index", "Value"],
    limit
  }) as DataConnectionConnectorPreviewRecordsResponse;
  const computations = await runtime.dispatch({
    operation: "previewRecords",
    connectorId: MATLAB_CONNECTOR_ID,
    sourceTypeId: MATLAB_SOURCE_TYPE_ID,
    objectRef: "computations:",
    fieldNames: ["Calculation", "Input Contract"],
    limit
  }) as DataConnectionConnectorPreviewRecordsResponse;
  const dryRunSyncStream = await runtime.dispatchRunSyncStream!({
    operation: "runSync",
    connectorId: MATLAB_CONNECTOR_ID,
    sourceTypeId: MATLAB_SOURCE_TYPE_ID,
    syncIds: [MATLAB_WORKSPACE_SYNC_ID],
    dryRun: true
  });
  const dryRunSync = dryRunSyncStream.response as DataConnectionConnectorRunSyncResponse;
  const results = await runtime.dispatch({
    operation: "previewRecords",
    connectorId: MATLAB_CONNECTOR_ID,
    sourceTypeId: MATLAB_SOURCE_TYPE_ID,
    objectRef: "results:",
    fieldNames: ["Name", "Rows", "URI"],
    limit
  }) as DataConnectionConnectorPreviewRecordsResponse;
  const ok = Boolean(
    discovered.ok
    && workspace.ok
    && variable.ok
    && computations.ok
    && computations.rows.some((row) => row[0] === "linear_system_solve")
    && dryRunSync.ok
    && results.ok
  );
  return {
    ok,
    connectorId: MATLAB_CONNECTOR_ID,
    sourceTypeId: MATLAB_SOURCE_TYPE_ID,
    pythonBridgeUrl: options.pythonBridgeUrl ?? baseConfig.pythonBridgeUrl ?? null,
    testConnection: {
      ok: testConnection.ok,
      status: "status" in testConnection ? testConnection.status : undefined,
      diagnostics: testConnection.diagnostics
    },
    discovered: {
      ok: discovered.ok,
      objectRefs: discovered.sources.map((source) => source.objectRef)
    },
    workspace: {
      ok: workspace.ok,
      rowCount: workspace.rowCount,
      sampleRows: workspace.rows.slice(0, Math.min(limit, 5)),
      diagnostics: workspace.diagnostics
    },
    variable: {
      ok: variable.ok,
      objectRef: `workspace:${variableName}`,
      rowCount: variable.rowCount,
      sampleRows: variable.rows.slice(0, Math.min(limit, 5)),
      diagnostics: variable.diagnostics
    },
    computations: {
      ok: computations.ok,
      rowCount: computations.rowCount,
      sampleRows: computations.rows.slice(0, Math.min(limit, 5)),
      diagnostics: computations.diagnostics
    },
    dryRunSync: {
      ok: dryRunSync.ok,
      runCount: dryRunSync.runs.length,
      firstRunStatus: dryRunSync.runs[0]?.status,
      firstArtifact: dryRunSync.runs[0]?.artifacts?.[0] ?? null,
      diagnostics: dryRunSync.diagnostics
    },
    results: {
      ok: results.ok,
      rowCount: results.rowCount,
      fields: results.fields.map((field) => field.name),
      sampleRows: results.rows.slice(0, Math.min(limit, 5)),
      diagnostics: results.diagnostics
    }
  };
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const result = await runMatlabConnectorServiceSmoke(args);
  console.log(JSON.stringify(result, null, 2));
  if (!result.ok) process.exitCode = 1;
}

function parseArgs(args: string[]): MatlabConnectorServiceSmokeOptions {
  const options: MatlabConnectorServiceSmokeOptions = {};
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === "--variable") {
      options.variableName = args[index + 1] ?? options.variableName;
      index += 1;
    } else if (arg === "--limit") {
      options.limit = Number.parseInt(args[index + 1] ?? "", 10);
      index += 1;
    } else if (arg === "--python-bridge-url") {
      options.pythonBridgeUrl = args[index + 1] ?? options.pythonBridgeUrl;
      index += 1;
    } else if (arg === "--assume-running") {
      options.assumeRunning = true;
    }
  }
  return options;
}

function positiveLimit(value: number | undefined): number {
  return Number.isFinite(value) && value && value > 0 ? Math.min(Math.floor(value), 100) : 5;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
