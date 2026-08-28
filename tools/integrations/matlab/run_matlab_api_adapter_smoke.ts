import {
  createMatlabConnectorAdapter
} from "../../../apps/api/src/data_connection/connectors/matlab/adapter.js";
import {
  MATLAB_CONNECTOR_ID,
  MATLAB_SOURCE_TYPE_ID,
  MATLAB_WORKSPACE_SYNC_ID
} from "../../../apps/api/src/data_connection/connectors/matlab/matlab_connector_config.js";

interface SmokeOptions {
  variableName: string;
  limit: number;
  liveWriteback: boolean;
  complexCompute: boolean;
  complexMatrixSize: number;
  linearSystemSize: number;
}

const options = parseArgs(process.argv.slice(2));
const connector = createMatlabConnectorAdapter();
const testConnection = await connector.testConnection?.({
  operation: "testConnection",
  connectorId: MATLAB_CONNECTOR_ID,
  sourceTypeId: MATLAB_SOURCE_TYPE_ID
});
const discovered = await connector.discoverSources?.({
  operation: "discoverSources",
  connectorId: MATLAB_CONNECTOR_ID,
  sourceTypeId: MATLAB_SOURCE_TYPE_ID,
  query: "workspace",
  limit: 20
});
const workspace = await connector.previewRecords?.({
  operation: "previewRecords",
  connectorId: MATLAB_CONNECTOR_ID,
  sourceTypeId: MATLAB_SOURCE_TYPE_ID,
  objectRef: "workspace:",
  fieldNames: ["Name", "Class"],
  limit: options.limit
});
const computations = await connector.previewRecords?.({
  operation: "previewRecords",
  connectorId: MATLAB_CONNECTOR_ID,
  sourceTypeId: MATLAB_SOURCE_TYPE_ID,
  objectRef: "computations:",
  fieldNames: ["Calculation", "Input Contract"],
  limit: options.limit
});
const dryRunWriteback = await connector.writeBackRecords?.({
  operation: "writeBackRecords",
  connectorId: MATLAB_CONNECTOR_ID,
  sourceTypeId: MATLAB_SOURCE_TYPE_ID,
  objectRef: "workspace:",
  action: "update",
  dryRun: true,
  records: [{
    fields: {
      variableName: options.variableName,
      value: [1.25, 0.8, 0.05]
    }
  }]
});
const liveWriteback = options.liveWriteback
  ? await connector.writeBackRecords?.({
      operation: "writeBackRecords",
      connectorId: MATLAB_CONNECTOR_ID,
      sourceTypeId: MATLAB_SOURCE_TYPE_ID,
      objectRef: "workspace:",
      action: "update",
      dryRun: false,
      records: [{
        fields: {
          variableName: options.variableName,
          value: [2.5, 1.5, 0.5]
        }
      }]
    })
  : null;
const matrixInputVariableName = sizedVariableName("foundryInputMatrix", options.complexMatrixSize);
const matrixResultVariableName = sizedVariableName("foundryMatrixSummary", options.complexMatrixSize);
const linearInputVariableName = sizedVariableName("foundryLinearSystem", options.linearSystemSize);
const linearResultVariableName = sizedVariableName("foundryLinearSolution", options.linearSystemSize);
const complexCompute = options.complexCompute
  ? await connector.writeBackRecords?.({
      operation: "writeBackRecords",
      connectorId: MATLAB_CONNECTOR_ID,
      sourceTypeId: MATLAB_SOURCE_TYPE_ID,
      objectRef: "workspace:",
      action: "compute",
      dryRun: false,
      records: [{
        fields: {
          variableName: matrixInputVariableName,
          resultVariableName: matrixResultVariableName,
          calculation: "matrix_svd_summary",
          value: matrixSvdInput(options.complexMatrixSize)
        }
      }, {
        fields: {
          variableName: linearInputVariableName,
          resultVariableName: linearResultVariableName,
          calculation: "linear_system_solve",
          value: linearSystemInput(options.linearSystemSize)
        }
      }]
    })
  : null;
const shouldPreviewVariable = !options.complexCompute || options.liveWriteback;
const variable = shouldPreviewVariable
  ? await connector.previewRecords?.({
      operation: "previewRecords",
      connectorId: MATLAB_CONNECTOR_ID,
      sourceTypeId: MATLAB_SOURCE_TYPE_ID,
      objectRef: `workspace:${options.variableName}`,
      fieldNames: ["Index", "Value"],
      limit: options.limit
    })
  : null;
const linearSolveResult = options.complexCompute
  ? await connector.previewRecords?.({
      operation: "previewRecords",
      connectorId: MATLAB_CONNECTOR_ID,
      sourceTypeId: MATLAB_SOURCE_TYPE_ID,
      objectRef: `workspace:${linearResultVariableName}`,
      fieldNames: ["Index", "Value", "Class", "Size"],
      limit: options.limit
    })
  : null;
const complexResult = options.complexCompute
  ? await connector.previewRecords?.({
      operation: "previewRecords",
      connectorId: MATLAB_CONNECTOR_ID,
      sourceTypeId: MATLAB_SOURCE_TYPE_ID,
      objectRef: `workspace:${matrixResultVariableName}`,
      fieldNames: ["Index", "Value", "Class", "Size"],
      limit: options.limit
    })
  : null;
const dryRunSync = await connector.runSync?.({
  operation: "runSync",
  connectorId: MATLAB_CONNECTOR_ID,
  sourceTypeId: MATLAB_SOURCE_TYPE_ID,
  syncIds: [MATLAB_WORKSPACE_SYNC_ID],
  dryRun: true
});
const invalidSync = await connector.runSync?.({
  operation: "runSync",
  connectorId: MATLAB_CONNECTOR_ID,
  sourceTypeId: MATLAB_SOURCE_TYPE_ID,
  syncIds: ["sync-matlab-not-real"],
  dryRun: true
});
const results = await connector.previewRecords?.({
  operation: "previewRecords",
  connectorId: MATLAB_CONNECTOR_ID,
  sourceTypeId: MATLAB_SOURCE_TYPE_ID,
  objectRef: "results:",
  fieldNames: ["Name", "Rows", "URI"],
  limit: options.limit
});
const liveWritebackResultVisible = !options.liveWriteback || Boolean(
  results?.ok
  && results.rows.some((row) => row[0] === `MATLAB writeback ${options.variableName}`)
);
const complexComputeResultVisible = !options.complexCompute || Boolean(
  results?.ok
  && results.rows.some((row) => row[0] === `MATLAB computation ${matrixResultVariableName}`)
  && results.rows.some((row) => row[0] === `MATLAB computation ${linearResultVariableName}`)
);

const ok = Boolean(
  testConnection?.ok
  && discovered?.ok
  && workspace?.ok
  && computations?.ok
  && computations.rows.some((row) => row[0] === "linear_system_solve")
  && (!shouldPreviewVariable || variable?.ok)
  && dryRunSync?.ok
  && dryRunWriteback?.ok
  && (!options.liveWriteback || liveWriteback?.ok)
  && (!options.complexCompute || (
    complexCompute?.ok
    && complexCompute.writes.length >= 2
    && complexResult?.ok
    && complexResult.rowCount > 0
    && linearSolveResult?.ok
    && linearSolveResult.rowCount > 0
  ))
  && invalidSync?.ok === false
  && invalidSync.diagnostics.some((diagnostic) => diagnostic.code === "matlab.sync.unknown_sync_id")
  && results?.ok
  && liveWritebackResultVisible
  && complexComputeResultVisible
);

const summary = {
  ok,
  connectorId: MATLAB_CONNECTOR_ID,
  sourceTypeId: MATLAB_SOURCE_TYPE_ID,
  connectorServiceUrl: process.env.MATLAB_CONNECTOR_SERVICE_URL ?? process.env.PLATFORM_MATLAB_CONNECTOR_SERVICE_URL ?? null,
  testConnection: testConnection
    ? {
        ok: testConnection.ok,
        status: "status" in testConnection ? testConnection.status : undefined,
        diagnostics: testConnection.diagnostics
      }
    : null,
  discovered: discovered
    ? {
        ok: discovered.ok,
        objectRefs: discovered.sources.map((source) => source.objectRef)
      }
    : null,
  workspace: workspace
    ? {
        ok: workspace.ok,
        rowCount: workspace.rowCount,
        sampleRows: workspace.rows.slice(0, Math.min(options.limit, 5)),
        diagnostics: workspace.diagnostics
      }
    : null,
  computations: computations
    ? {
        ok: computations.ok,
        rowCount: computations.rowCount,
        sampleRows: computations.rows.slice(0, Math.min(options.limit, 5)),
        diagnostics: computations.diagnostics
      }
    : null,
  variable: variable
    ? {
        ok: variable.ok,
        objectRef: `workspace:${options.variableName}`,
        rowCount: variable.rowCount,
        sampleRows: variable.rows.slice(0, Math.min(options.limit, 5)),
        diagnostics: variable.diagnostics
      }
    : null,
  dryRunSync: dryRunSync
    ? {
        ok: dryRunSync.ok,
        runCount: dryRunSync.runs.length,
        firstRunStatus: dryRunSync.runs[0]?.status,
        firstArtifact: dryRunSync.runs[0]?.artifacts?.[0] ?? null,
        diagnostics: dryRunSync.diagnostics
      }
    : null,
  dryRunWriteback: dryRunWriteback
    ? {
        ok: dryRunWriteback.ok,
        writeCount: dryRunWriteback.writes.length,
        firstWrite: dryRunWriteback.writes[0] ?? null,
        diagnostics: dryRunWriteback.diagnostics
      }
    : null,
  liveWriteback: liveWriteback
    ? {
        ok: liveWriteback.ok,
        writeCount: liveWriteback.writes.length,
        firstWrite: liveWriteback.writes[0] ?? null,
        resultVisible: liveWritebackResultVisible,
        diagnostics: liveWriteback.diagnostics
      }
    : null,
  complexCompute: complexCompute
    ? {
        ok: complexCompute.ok,
        inputSizes: {
          matrix: `${options.complexMatrixSize}x${options.complexMatrixSize}`,
          linearSystem: `${options.linearSystemSize}x${options.linearSystemSize}`
        },
        writeCount: complexCompute.writes.length,
        firstWrite: complexCompute.writes[0] ?? null,
        resultPreview: complexResult
          ? {
              ok: complexResult.ok,
              objectRef: `workspace:${matrixResultVariableName}`,
              rowCount: complexResult.rowCount,
              sampleRows: complexResult.rows.slice(0, Math.min(options.limit, 5)),
              diagnostics: complexResult.diagnostics
            }
          : null,
        linearSolvePreview: linearSolveResult
          ? {
              ok: linearSolveResult.ok,
              objectRef: `workspace:${linearResultVariableName}`,
              rowCount: linearSolveResult.rowCount,
              sampleRows: linearSolveResult.rows.slice(0, Math.min(options.limit, 5)),
              diagnostics: linearSolveResult.diagnostics
            }
          : null,
        resultVisible: complexComputeResultVisible,
        diagnostics: complexCompute.diagnostics
      }
    : null,
  invalidSync: invalidSync
    ? {
        ok: invalidSync.ok,
        runCount: invalidSync.runs.length,
        diagnostics: invalidSync.diagnostics
      }
    : null,
  results: results
    ? {
        ok: results.ok,
        rowCount: results.rowCount,
        fields: results.fields.map((field) => field.name),
        sampleRows: results.rows.slice(0, Math.min(options.limit, 5)),
        diagnostics: results.diagnostics
      }
    : null
};

console.log(JSON.stringify(summary, null, 2));
if (!ok) process.exitCode = 1;

function parseArgs(args: string[]): SmokeOptions {
  const options: SmokeOptions = {
    variableName: process.env.MATLAB_SMOKE_VARIABLE ?? "controllerGain",
    limit: positiveLimit(Number.parseInt(process.env.MATLAB_SMOKE_LIMIT ?? "", 10), 5),
    liveWriteback: truthy(process.env.MATLAB_SMOKE_LIVE_WRITEBACK),
    complexCompute: truthy(process.env.MATLAB_SMOKE_COMPLEX_COMPUTE),
    complexMatrixSize: positiveSize(Number.parseInt(process.env.MATLAB_SMOKE_COMPLEX_MATRIX_SIZE ?? "", 10), 3),
    linearSystemSize: positiveSize(Number.parseInt(process.env.MATLAB_SMOKE_LINEAR_SYSTEM_SIZE ?? "", 10), 3)
  };
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === "--variable") {
      options.variableName = args[index + 1] ?? options.variableName;
      index += 1;
    } else if (arg === "--limit") {
      options.limit = positiveLimit(Number.parseInt(args[index + 1] ?? "", 10), options.limit);
      index += 1;
    } else if (arg === "--live-writeback") {
      options.liveWriteback = true;
    } else if (arg === "--complex-compute") {
      options.complexCompute = true;
    } else if (arg === "--complex-size") {
      const size = positiveSize(Number.parseInt(args[index + 1] ?? "", 10), options.complexMatrixSize);
      options.complexMatrixSize = size;
      options.linearSystemSize = size;
      index += 1;
    } else if (arg === "--complex-matrix-size") {
      options.complexMatrixSize = positiveSize(Number.parseInt(args[index + 1] ?? "", 10), options.complexMatrixSize);
      index += 1;
    } else if (arg === "--linear-system-size") {
      options.linearSystemSize = positiveSize(Number.parseInt(args[index + 1] ?? "", 10), options.linearSystemSize);
      index += 1;
    }
  }
  return options;
}

function positiveLimit(value: number, fallback: number): number {
  return Number.isFinite(value) && value > 0 ? Math.min(Math.floor(value), 100) : fallback;
}

function positiveSize(value: number, fallback: number): number {
  return Number.isFinite(value) && value > 1 ? Math.min(Math.floor(value), 100) : fallback;
}

function truthy(value: string | undefined): boolean {
  return value === "1" || value?.toLowerCase() === "true" || value?.toLowerCase() === "yes";
}

function sizedVariableName(base: string, size: number): string {
  return size === 3 ? base : `${base}${size}`;
}

function matrixSvdInput(size: number): number[][] {
  if (size === 3) {
    return [
      [4, 1, 0],
      [1, 3, 1],
      [0, 1, 2]
    ];
  }
  return Array.from({ length: size }, (_, row) => (
    Array.from({ length: size }, (_, column) => {
      const diagonalBoost = row === column ? size + 1 : 0;
      return ((row + 1) * (column + 2)) % 17 + diagonalBoost;
    })
  ));
}

function linearSystemInput(size: number): { A: number[][]; b: number[] } {
  if (size === 3) {
    return {
      A: [
        [3, 1, 0],
        [1, 4, 1],
        [0, 1, 2]
      ],
      b: [5, 12, 8]
    };
  }
  return {
    A: Array.from({ length: size }, (_, row) => (
      Array.from({ length: size }, (_, column) => {
        if (row === column) return 4;
        return Math.abs(row - column) === 1 ? 1 : 0;
      })
    )),
    b: Array.from({ length: size }, (_, index) => index + 1)
  };
}
