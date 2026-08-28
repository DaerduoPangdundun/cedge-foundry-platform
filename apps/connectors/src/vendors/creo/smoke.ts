import { mkdir, rm, stat } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import type {
  DataConnectionConnectorDiscoverSourcesResponse,
  DataConnectionConnectorPreviewRecordsResponse,
  DataConnectionConnectorRunSyncResponse,
  DataConnectionConnectorTestConnectionResponse,
  DataConnectionConnectorWriteBackResponse
} from "#shared/data-connection";
import { createConnectorServiceRuntime } from "../../service_dispatch.js";
import {
  createCreoConnectorServiceRuntime,
  CREO_BOM_SYNC_ID,
  CREO_CONNECTOR_ID,
  CREO_MODEL_SYNC_ID,
  CREO_PARAMETER_SYNC_ID,
  CREO_RESULTS_SYNC_ID,
  CREO_SOURCE_TYPE_ID,
  creoServiceConfigFromEnv
} from "./service.js";

export interface CreoConnectorServiceSmokeOptions {
  limit?: number;
  nativeBridgePath?: string;
  assumeRunning?: boolean;
  enableWriteback?: boolean;
  liveExportDir?: string;
  liveExportFormats?: string[];
}

export async function runCreoConnectorServiceSmoke(
  options: CreoConnectorServiceSmokeOptions = {}
): Promise<Record<string, unknown>> {
  const baseConfig = creoServiceConfigFromEnv();
  const limit = positiveLimit(options.limit ?? baseConfig.previewLimit);
  const runtime = createConnectorServiceRuntime(createCreoConnectorServiceRuntime({
    ...baseConfig,
    nativeBridgePath: options.nativeBridgePath ?? baseConfig.nativeBridgePath,
    assumeRunning: options.assumeRunning ?? baseConfig.assumeRunning,
    enableWriteback: options.enableWriteback ?? baseConfig.enableWriteback,
    previewLimit: limit
  }));
  const testConnection = await runtime.dispatch({
    operation: "testConnection",
    connectorId: CREO_CONNECTOR_ID,
    sourceTypeId: CREO_SOURCE_TYPE_ID
  }) as DataConnectionConnectorTestConnectionResponse;
  const discovered = await runtime.dispatch({
    operation: "discoverSources",
    connectorId: CREO_CONNECTOR_ID,
    sourceTypeId: CREO_SOURCE_TYPE_ID,
    limit: 20
  }) as DataConnectionConnectorDiscoverSourcesResponse;
  const model = await runtime.dispatch({
    operation: "previewRecords",
    connectorId: CREO_CONNECTOR_ID,
    sourceTypeId: CREO_SOURCE_TYPE_ID,
    objectRef: "model:active",
    fieldNames: ["Model Name", "Model Type"],
    limit
  }) as DataConnectionConnectorPreviewRecordsResponse;
  const parameters = await runtime.dispatch({
    operation: "previewRecords",
    connectorId: CREO_CONNECTOR_ID,
    sourceTypeId: CREO_SOURCE_TYPE_ID,
    objectRef: "parameters:active",
    fieldNames: ["Name", "Value"],
    limit
  }) as DataConnectionConnectorPreviewRecordsResponse;
  const features = await runtime.dispatch({
    operation: "previewRecords",
    connectorId: CREO_CONNECTOR_ID,
    sourceTypeId: CREO_SOURCE_TYPE_ID,
    objectRef: "features:active",
    fieldNames: ["Feature ID", "Name", "Type"],
    limit
  }) as DataConnectionConnectorPreviewRecordsResponse;
  const bom = await runtime.dispatch({
    operation: "previewRecords",
    connectorId: CREO_CONNECTOR_ID,
    sourceTypeId: CREO_SOURCE_TYPE_ID,
    objectRef: "bom:active",
    fieldNames: ["Component", "Quantity"],
    limit
  }) as DataConnectionConnectorPreviewRecordsResponse;
  const mass = await runtime.dispatch({
    operation: "previewRecords",
    connectorId: CREO_CONNECTOR_ID,
    sourceTypeId: CREO_SOURCE_TYPE_ID,
    objectRef: "mass-properties:active",
    fieldNames: ["Property", "Value"],
    limit
  }) as DataConnectionConnectorPreviewRecordsResponse;
  const exportsPreview = await runtime.dispatch({
    operation: "previewRecords",
    connectorId: CREO_CONNECTOR_ID,
    sourceTypeId: CREO_SOURCE_TYPE_ID,
    objectRef: "exports:",
    fieldNames: ["Result ID", "Name", "Kind"],
    limit
  }) as DataConnectionConnectorPreviewRecordsResponse;
  const dryRunSyncStream = await runtime.dispatchRunSyncStream!({
    operation: "runSync",
    connectorId: CREO_CONNECTOR_ID,
    sourceTypeId: CREO_SOURCE_TYPE_ID,
    syncIds: [CREO_MODEL_SYNC_ID, CREO_PARAMETER_SYNC_ID, CREO_BOM_SYNC_ID, CREO_RESULTS_SYNC_ID],
    dryRun: true
  });
  const dryRunSync = dryRunSyncStream.response as DataConnectionConnectorRunSyncResponse;
  const writebackParameter = parameters.rows[0]?.[0] ?? "MATERIAL";
  const writeback = await runtime.dispatch({
    operation: "writeBackRecords",
    connectorId: CREO_CONNECTOR_ID,
    sourceTypeId: CREO_SOURCE_TYPE_ID,
    objectRef: "parameters:active",
    action: "update",
    dryRun: true,
    records: [{
      fields: {
        operation: "updateParameter",
        parameterName: writebackParameter,
        value: "AL7075"
      }
    }]
  }) as DataConnectionConnectorWriteBackResponse;
  const regenerate = await runtime.dispatch({
    operation: "writeBackRecords",
    connectorId: CREO_CONNECTOR_ID,
    sourceTypeId: CREO_SOURCE_TYPE_ID,
    objectRef: "model:active",
    action: "compute",
    dryRun: true,
    records: [{
      fields: { operation: "regenerate" }
    }]
  }) as DataConnectionConnectorWriteBackResponse;
  const modelName = String(model.rows[0]?.[0] ?? "ACTIVE_MODEL");
  const exportDryRun = await dispatchExport(runtime, "STEP", `${modelName}.stp`, true);
  const igesExportDryRun = await dispatchExport(runtime, "IGES", `${modelName}.igs`, true);
  const stlExportDryRun = await dispatchExport(runtime, "STL", `${modelName}.stl`, true);
  const stlAsciiExportDryRun = await dispatchExport(runtime, "STL-ASCII", `${modelName}.stl`, true);
  const liveExport = options.liveExportDir
    ? await runLiveExportSmoke(runtime, modelName, options.liveExportDir, options.liveExportFormats)
    : null;
  const ok = Boolean(
    testConnection.ok
    && discovered.ok
    && discovered.sources.some((source) => source.objectRef === "parameters:active")
    && discovered.sources.some((source) => source.objectRef === "exports:")
    && model.ok
    && parameters.ok
    && features.ok
    && bom.ok
    && mass.ok
    && exportsPreview.ok
    && exportsPreview.rows.length > 0
    && dryRunSync.ok
    && writeback.ok
    && regenerate.ok
    && exportDryRun.ok
    && igesExportDryRun.ok
    && stlExportDryRun.ok
    && stlAsciiExportDryRun.ok
    && (liveExport === null || liveExport.ok)
  );
  return {
    ok,
    connectorId: CREO_CONNECTOR_ID,
    sourceTypeId: CREO_SOURCE_TYPE_ID,
    nativeBridgePath: options.nativeBridgePath ?? baseConfig.nativeBridgePath ?? null,
    testConnection: {
      ok: testConnection.ok,
      status: "status" in testConnection ? testConnection.status : undefined,
      summary: "summary" in testConnection ? testConnection.summary : undefined,
      diagnostics: testConnection.diagnostics
    },
    discovered: {
      ok: discovered.ok,
      objectRefs: discovered.sources.map((source) => source.objectRef)
    },
    model: {
      ok: model.ok,
      rowCount: model.rowCount,
      fields: model.fields.map((field) => field.name),
      sampleRows: model.rows.slice(0, Math.min(limit, 5)),
      diagnostics: model.diagnostics
    },
    parameters: {
      ok: parameters.ok,
      rowCount: parameters.rowCount,
      fields: parameters.fields.map((field) => field.name),
      sampleRows: parameters.rows.slice(0, Math.min(limit, 5)),
      diagnostics: parameters.diagnostics
    },
    features: {
      ok: features.ok,
      rowCount: features.rowCount,
      fields: features.fields.map((field) => field.name),
      sampleRows: features.rows.slice(0, Math.min(limit, 5)),
      diagnostics: features.diagnostics
    },
    bom: {
      ok: bom.ok,
      rowCount: bom.rowCount,
      fields: bom.fields.map((field) => field.name),
      sampleRows: bom.rows.slice(0, Math.min(limit, 5)),
      diagnostics: bom.diagnostics
    },
    mass: {
      ok: mass.ok,
      rowCount: mass.rowCount,
      fields: mass.fields.map((field) => field.name),
      sampleRows: mass.rows.slice(0, Math.min(limit, 5)),
      diagnostics: mass.diagnostics
    },
    exports: {
      ok: exportsPreview.ok,
      rowCount: exportsPreview.rowCount,
      fields: exportsPreview.fields.map((field) => field.name),
      sampleRows: exportsPreview.rows.slice(0, Math.min(limit, 5)),
      diagnostics: exportsPreview.diagnostics
    },
    dryRunSync: {
      ok: dryRunSync.ok,
      runCount: dryRunSync.runs.length,
      runIds: dryRunSync.runs.map((run) => run.syncId),
      runStatuses: dryRunSync.runs.map((run) => run.status),
      firstRunStatus: dryRunSync.runs[0]?.status,
      firstArtifact: dryRunSync.runs[0]?.artifacts?.[0] ?? null,
      diagnostics: dryRunSync.diagnostics
    },
    writeback: {
      ok: writeback.ok,
      dryRun: writeback.dryRun,
      firstWrite: writeback.writes[0] ?? null,
      diagnostics: writeback.diagnostics
    },
    regenerate: {
      ok: regenerate.ok,
      dryRun: regenerate.dryRun,
      firstWrite: regenerate.writes[0] ?? null,
      diagnostics: regenerate.diagnostics
    },
    export: {
      ok: exportDryRun.ok,
      dryRun: exportDryRun.dryRun,
      firstWrite: exportDryRun.writes[0] ?? null,
      diagnostics: exportDryRun.diagnostics
    },
    igesExport: {
      ok: igesExportDryRun.ok,
      dryRun: igesExportDryRun.dryRun,
      firstWrite: igesExportDryRun.writes[0] ?? null,
      diagnostics: igesExportDryRun.diagnostics
    },
    stlExport: {
      ok: stlExportDryRun.ok,
      dryRun: stlExportDryRun.dryRun,
      firstWrite: stlExportDryRun.writes[0] ?? null,
      diagnostics: stlExportDryRun.diagnostics
    },
    stlAsciiExport: {
      ok: stlAsciiExportDryRun.ok,
      dryRun: stlAsciiExportDryRun.dryRun,
      firstWrite: stlAsciiExportDryRun.writes[0] ?? null,
      diagnostics: stlAsciiExportDryRun.diagnostics
    },
    liveExport
  };
}

async function runLiveExportSmoke(
  runtime: ReturnType<typeof createConnectorServiceRuntime>,
  modelName: string,
  liveExportDir: string,
  requestedFormats: string[] = []
): Promise<Record<string, unknown>> {
  const outputDir = path.resolve(liveExportDir);
  await mkdir(outputDir, { recursive: true });
  const baseName = safeFileBase(modelName);
  const formats = exportFormatsForSmoke(requestedFormats);
  const targets = formats.map((format) => ({
    format,
    key: exportFormatKey(format),
    path: path.join(outputDir, `${baseName}.${exportFormatKey(format)}.live-smoke.${extensionForExportFormat(format)}`)
  }));
  await Promise.all(targets.map((target) => rm(target.path, { force: true })));

  const previousWriteback = process.env.CREO_CONNECTOR_ENABLE_WRITEBACK;
  process.env.CREO_CONNECTOR_ENABLE_WRITEBACK = "true";
  try {
    const results = Object.fromEntries(await Promise.all(targets.map(async (target) => {
      const response = await dispatchExport(runtime, target.format, target.path, false);
      const file = await fileEvidence(target.path);
      return [target.key, {
        ok: response.ok,
        format: target.format,
        firstWrite: response.writes[0] ?? null,
        diagnostics: response.diagnostics,
        file
      }];
    })));
    const step = results.step ?? null;
    const stl = results.stl ?? null;
    return {
      ok: Object.values(results).every((result) => liveExportResultOk(result)),
      outputDir,
      formats: results,
      step,
      stl
    };
  } finally {
    if (previousWriteback === undefined) {
      delete process.env.CREO_CONNECTOR_ENABLE_WRITEBACK;
    } else {
      process.env.CREO_CONNECTOR_ENABLE_WRITEBACK = previousWriteback;
    }
  }
}

async function dispatchExport(
  runtime: ReturnType<typeof createConnectorServiceRuntime>,
  format: string,
  outputPath: string,
  dryRun: boolean
): Promise<DataConnectionConnectorWriteBackResponse> {
  return await runtime.dispatch({
    operation: "writeBackRecords",
    connectorId: CREO_CONNECTOR_ID,
    sourceTypeId: CREO_SOURCE_TYPE_ID,
    objectRef: "exports:",
    action: "create",
    dryRun,
    records: [{
      fields: {
        operation: "export",
        format,
        outputPath
      }
    }]
  }) as DataConnectionConnectorWriteBackResponse;
}

function liveExportResultOk(value: unknown): boolean {
  if (!value || typeof value !== "object") return false;
  const result = value as { ok?: unknown; firstWrite?: { status?: unknown } | null; file?: { exists?: unknown; size?: unknown } };
  return result.ok === true
    && result.firstWrite?.status === "completed"
    && result.file?.exists === true
    && typeof result.file.size === "number"
    && result.file.size > 0;
}

async function fileEvidence(filePath: string): Promise<{ path: string; exists: boolean; size: number }> {
  try {
    const info = await stat(filePath);
    return { path: filePath, exists: info.isFile(), size: info.size };
  } catch {
    return { path: filePath, exists: false, size: 0 };
  }
}

function safeFileBase(value: string): string {
  const sanitized = value.trim().replace(/[^A-Za-z0-9_.-]+/g, "_").replace(/^\.+/, "");
  return sanitized || "ACTIVE_MODEL";
}

function exportFormatsForSmoke(requestedFormats: string[]): string[] {
  const formats = ["STEP", "STL", ...requestedFormats]
    .map((format) => format.trim())
    .filter(Boolean);
  return Array.from(new Map(formats.map((format) => [exportFormatKey(format), format])).values());
}

function exportFormatKey(format: string): string {
  return format.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "export";
}

function extensionForExportFormat(format: string): string {
  const key = exportFormatKey(format);
  if (key === "step" || key === "stp") return "stp";
  if (key === "iges" || key === "igs") return "igs";
  if (key === "stl" || key === "stl_binary" || key === "stlb" || key === "stl_ascii" || key === "stla") return "stl";
  return key;
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const result = await runCreoConnectorServiceSmoke(args);
  console.log(JSON.stringify(result, null, 2));
  if (!result.ok) process.exitCode = 1;
}

function parseArgs(args: string[]): CreoConnectorServiceSmokeOptions {
  const options: CreoConnectorServiceSmokeOptions = {};
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === "--limit") {
      options.limit = Number.parseInt(args[index + 1] ?? "", 10);
      index += 1;
    } else if (arg === "--native-bridge-path") {
      options.nativeBridgePath = args[index + 1] ?? options.nativeBridgePath;
      index += 1;
    } else if (arg === "--assume-running") {
      options.assumeRunning = true;
    } else if (arg === "--enable-writeback") {
      options.enableWriteback = true;
    } else if (arg === "--live-export-dir") {
      options.liveExportDir = args[index + 1] ?? options.liveExportDir;
      options.enableWriteback = true;
      index += 1;
    } else if (arg === "--live-export-format") {
      options.liveExportFormats = [...(options.liveExportFormats ?? []), args[index + 1] ?? ""];
      options.enableWriteback = true;
      index += 1;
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
