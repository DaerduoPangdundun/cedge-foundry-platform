import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { access } from "node:fs/promises";
import path from "node:path";
import { describe, it } from "node:test";
import { createConnectorServiceRuntime } from "../../service_dispatch.js";
import {
  creoNativeBridgeRequestFor,
  creoServiceConfigFromEnv,
  createCreoConnectorServiceRuntime,
  CREO_BOM_SYNC_ID,
  CREO_CONNECTOR_ID,
  CREO_MODEL_SYNC_ID,
  CREO_PARAMETER_SYNC_ID,
  CREO_RESULTS_SYNC_ID,
  CREO_SOURCE_TYPE_ID,
  type CreoRuntimeProbe
} from "./service.js";
import { runCreoConnectorServiceSmoke } from "./smoke.js";

const runningProbe: CreoRuntimeProbe = {
  detect: () => ({
    running: true,
    processes: ["parametric", "xtop"],
    diagnostics: []
  })
};

const BUILT_SCAFFOLD_BRIDGE = path.resolve("build", "creo-native-bridge", "Release", "creo-native-bridge.exe");

async function invokeBuiltNativeBridge(request: Record<string, unknown>): Promise<Record<string, any> | null> {
  try {
    await access(BUILT_SCAFFOLD_BRIDGE);
  } catch {
    return null;
  }
  return new Promise((resolve, reject) => {
    const child = spawn(BUILT_SCAFFOLD_BRIDGE, ["--json-rpc"], {
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true
    });
    const stdout: Buffer[] = [];
    const stderr: Buffer[] = [];
    const timeout = setTimeout(() => {
      child.kill();
      reject(new Error("Built Creo native bridge scaffold test timed out."));
    }, 10_000);
    child.stdout.on("data", (chunk) => stdout.push(Buffer.from(chunk)));
    child.stderr.on("data", (chunk) => stderr.push(Buffer.from(chunk)));
    child.once("error", (error) => {
      clearTimeout(timeout);
      reject(error);
    });
    child.once("close", (code) => {
      clearTimeout(timeout);
      const output = Buffer.concat(stdout).toString("utf8").trim();
      if (code !== 0) {
        reject(new Error(Buffer.concat(stderr).toString("utf8").trim() || `Creo native bridge exited with code ${code}.`));
        return;
      }
      resolve(JSON.parse(output));
    });
    child.stdin.end(JSON.stringify(request));
  });
}

describe("Creo connector service scaffold", () => {
  it("reads native bridge timeout from the connector environment", () => {
    const config = creoServiceConfigFromEnv({
      CREO_NATIVE_BRIDGE_TIMEOUT_MS: "45000"
    } as NodeJS.ProcessEnv);

    assert.equal(config.nativeBridgeTimeoutMs, 45_000);
  });

  it("validates the connector service runtime contract", () => {
    const runtime = createCreoConnectorServiceRuntime(undefined, { probe: runningProbe });
    const service = createConnectorServiceRuntime(runtime);
    const validation = service.validate();

    assert.equal(validation.ok, true);
    assert.deepEqual(validation.gaps, []);
    assert.ok(validation.operations.includes("runSync"));
    assert.ok(runtime.manifest.capabilities.includes("native_cad_bridge"));
    assert.ok(runtime.manifest.governance.writebackPolicy.includes("C++ bridge"));
  });

  it("detects a running Creo process and discovers CAD object refs", async () => {
    const service = createConnectorServiceRuntime(createCreoConnectorServiceRuntime({
      assumeRunning: false,
      enableWriteback: false,
      previewLimit: 10
    }, { probe: runningProbe }));

    const connection = await service.dispatch({
      operation: "testConnection",
      connectorId: CREO_CONNECTOR_ID,
      sourceTypeId: CREO_SOURCE_TYPE_ID
    });
    assert.equal(connection.operation, "testConnection");
    assert.equal(connection.status, "ready");
    assert.match(connection.summary, /parametric/);

    const discovered = await service.dispatch({
      operation: "discoverSources",
      connectorId: CREO_CONNECTOR_ID,
      sourceTypeId: CREO_SOURCE_TYPE_ID,
      query: "active"
    });
    assert.equal(discovered.operation, "discoverSources");
    assert.equal(discovered.ok, true);
    assert.ok(discovered.sources.some((source) => source.objectRef === "parameters:active"));
    assert.ok(discovered.sources.some((source) => source.objectRef === "bom:active"));
  });

  it("returns parameter and BOM preview rows", async () => {
    const service = createConnectorServiceRuntime(createCreoConnectorServiceRuntime({
      assumeRunning: true,
      enableWriteback: false,
      previewLimit: 10
    }, { probe: runningProbe }));

    const parameterPreview = await service.dispatch({
      operation: "previewRecords",
      connectorId: CREO_CONNECTOR_ID,
      sourceTypeId: CREO_SOURCE_TYPE_ID,
      objectRef: "parameters:active",
      fieldNames: ["Name", "Value"],
      limit: 2
    });
    assert.equal(parameterPreview.operation, "previewRecords");
    assert.deepEqual(parameterPreview.fields.map((field) => field.name), ["Name", "Value"]);
    assert.deepEqual(parameterPreview.rows[0], ["MATERIAL", "AL6061"]);

    const bomPreview = await service.dispatch({
      operation: "previewRecords",
      connectorId: CREO_CONNECTOR_ID,
      sourceTypeId: CREO_SOURCE_TYPE_ID,
      objectRef: "bom:active",
      fieldNames: ["Component", "Quantity"],
      limit: 2
    });
    assert.equal(bomPreview.operation, "previewRecords");
    assert.deepEqual(bomPreview.rows[0], ["BASE_PLATE.PRT", "1"]);
  });

  it("plans dry-run sync artifacts and rejects unknown sync ids", async () => {
    const service = createConnectorServiceRuntime(createCreoConnectorServiceRuntime({
      assumeRunning: true,
      enableWriteback: false,
      previewLimit: 10
    }, { probe: runningProbe }));

    const dryRunStream = await service.dispatchRunSyncStream!({
      operation: "runSync",
      connectorId: CREO_CONNECTOR_ID,
      sourceTypeId: CREO_SOURCE_TYPE_ID,
      syncIds: [CREO_PARAMETER_SYNC_ID, CREO_BOM_SYNC_ID],
      dryRun: true
    });
    const dryRun = dryRunStream.response;
    assert.equal(dryRun.operation, "runSync");
    assert.equal(dryRun.ok, true);
    assert.deepEqual(dryRun.runs.map((run) => run.syncId), [CREO_PARAMETER_SYNC_ID, CREO_BOM_SYNC_ID]);
    assert.equal(dryRun.runs[0]?.artifacts?.[0]?.kind, "sample_table");
    assert.equal(dryRun.runs[0]?.artifacts?.[0]?.rows, undefined);
    assert.equal(dryRunStream.artifacts.length, 2);
    const streamedRows: unknown[] = [];
    for await (const row of dryRunStream.artifacts[0]!.rows) streamedRows.push(row);
    assert.equal(streamedRows.length, dryRun.runs[0]?.artifacts?.[0]?.rowCount);

    const unknownStream = await service.dispatchRunSyncStream!({
      operation: "runSync",
      connectorId: CREO_CONNECTOR_ID,
      sourceTypeId: CREO_SOURCE_TYPE_ID,
      syncIds: ["sync-creo-not-real"],
      dryRun: true
    });
    const unknown = unknownStream.response;
    assert.equal(unknown.operation, "runSync");
    assert.equal(unknown.ok, false);
    assert.equal(unknown.diagnostics.some((diagnostic) => diagnostic.code === "creo.sync.unknown_sync_id"), true);
    assert.deepEqual(unknownStream.artifacts, []);
  });

  it("normalizes governed parameter writeback records for the native bridge", () => {
    const nativeRequest = creoNativeBridgeRequestFor({
      operation: "writeBackRecords",
      connectorId: CREO_CONNECTOR_ID,
      sourceTypeId: CREO_SOURCE_TYPE_ID,
      objectRef: "parameters:active",
      action: "update",
      dryRun: true,
      records: [{
        recordId: "MATERIAL",
        fields: { operation: "updateParameter", value: "AL7075" }
      }]
    });

    assert.equal(nativeRequest.objectRef, "parameters:active/MATERIAL");
    assert.equal(nativeRequest.parameterName, "MATERIAL");
    assert.equal(nativeRequest.value, "AL7075");
  });

  it("normalizes regeneration writeback records for the native bridge", () => {
    const nativeRequest = creoNativeBridgeRequestFor({
      operation: "writeBackRecords",
      connectorId: CREO_CONNECTOR_ID,
      sourceTypeId: CREO_SOURCE_TYPE_ID,
      objectRef: "model:active",
      action: "compute",
      dryRun: true,
      records: [{
        fields: { operation: "regenerate" }
      }]
    });

    assert.equal(nativeRequest.action, "compute");
    assert.equal(nativeRequest.objectRef, "results:regenerate");
  });

  it("normalizes export writeback records for the native bridge", () => {
    const nativeRequest = creoNativeBridgeRequestFor({
      operation: "writeBackRecords",
      connectorId: CREO_CONNECTOR_ID,
      sourceTypeId: CREO_SOURCE_TYPE_ID,
      objectRef: "exports:",
      action: "create",
      dryRun: true,
      records: [{
        fields: { operation: "export", format: "STEP", outputPath: "PRT0007.stp" }
      }]
    });

    assert.equal(nativeRequest.action, "create");
    assert.equal(nativeRequest.objectRef, "exports:step");
    assert.equal(nativeRequest.format, "STEP");
    assert.equal(nativeRequest.outputPath, "PRT0007.stp");
  });

  it("executes the built C++ scaffold bridge with aligned source refs and sync runs", async () => {
    const discovered = await invokeBuiltNativeBridge({
      operation: "discoverSources",
      connectorId: CREO_CONNECTOR_ID,
      sourceTypeId: CREO_SOURCE_TYPE_ID,
      limit: 20
    });
    if (!discovered) return;

    assert.equal(discovered.operation, "discoverSources");
    assert.deepEqual(discovered.sources.map((source: { objectRef: string }) => source.objectRef), [
      "session:active",
      "model:active",
      "parameters:active",
      "features:active",
      "bom:active",
      "mass-properties:active",
      "exports:",
      "results:"
    ]);

    const massPreview = await invokeBuiltNativeBridge({
      operation: "previewRecords",
      connectorId: CREO_CONNECTOR_ID,
      sourceTypeId: CREO_SOURCE_TYPE_ID,
      objectRef: "mass-properties:active",
      limit: 5
    });
    assert.deepEqual(massPreview?.fields.map((field: { name: string }) => field.name), ["Property", "Value", "Unit", "Source"]);
    assert.deepEqual(massPreview?.rows[0], ["mass", "12.45", "kg", "creo-native-bridge"]);

    const retiredSync = await invokeBuiltNativeBridge({
      operation: "runSync",
      connectorId: CREO_CONNECTOR_ID,
      sourceTypeId: CREO_SOURCE_TYPE_ID,
      syncIds: [CREO_MODEL_SYNC_ID],
      dryRun: true
    });
    assert.equal(retiredSync?.ok, false);
    assert.equal(retiredSync?.diagnostics?.[0]?.code, "creo.operation.unsupported");
  });


  it("allows dry-run writeback and blocks live writeback until the C++ bridge is enabled", async () => {
    const service = createConnectorServiceRuntime(createCreoConnectorServiceRuntime({
      assumeRunning: true,
      enableWriteback: false,
      previewLimit: 10
    }, { probe: runningProbe }));

    const dryRun = await service.dispatch({
      operation: "writeBackRecords",
      connectorId: CREO_CONNECTOR_ID,
      sourceTypeId: CREO_SOURCE_TYPE_ID,
      objectRef: "parameters:active",
      action: "update",
      dryRun: true,
      records: [{
        fields: { operation: "updateParameter", parameterName: "MATERIAL", value: "AL7075" }
      }]
    });
    assert.equal(dryRun.operation, "writeBackRecords");
    assert.equal(dryRun.ok, true);
    assert.equal(dryRun.writes[0]?.objectRef, "parameters:active/MATERIAL");
    assert.equal(dryRun.writes[0]?.status, "completed");

    const live = await service.dispatch({
      operation: "writeBackRecords",
      connectorId: CREO_CONNECTOR_ID,
      sourceTypeId: CREO_SOURCE_TYPE_ID,
      objectRef: "parameters:active",
      action: "update",
      dryRun: false,
      records: [{
        fields: { operation: "updateParameter", parameterName: "MATERIAL", value: "AL7075" }
      }]
    });
    assert.equal(live.operation, "writeBackRecords");
    assert.equal(live.ok, false);
    assert.equal(live.writes[0]?.status, "blocked");
    assert.equal(live.writes[0]?.blockers.some((blocker) => blocker.includes("CREO_NATIVE_BRIDGE_PATH")), true);
  });

  it("plans dry-run regeneration through the writeback surface", async () => {
    const service = createConnectorServiceRuntime(createCreoConnectorServiceRuntime({
      assumeRunning: true,
      enableWriteback: false,
      previewLimit: 10
    }, { probe: runningProbe }));

    const dryRun = await service.dispatch({
      operation: "writeBackRecords",
      connectorId: CREO_CONNECTOR_ID,
      sourceTypeId: CREO_SOURCE_TYPE_ID,
      objectRef: "model:active",
      action: "compute",
      dryRun: true,
      records: [{
        fields: { operation: "regenerate" }
      }]
    });
    assert.equal(dryRun.operation, "writeBackRecords");
    assert.equal(dryRun.ok, true);
    assert.equal(dryRun.writes[0]?.objectRef, "results:regenerate");
    assert.equal(dryRun.writes[0]?.status, "completed");
  });

  it("runs the local Creo connector service smoke flow", async () => {
    const smoke = await runCreoConnectorServiceSmoke({
      assumeRunning: true,
      limit: 2
    }) as {
      ok: boolean;
      discovered: { objectRefs: string[] };
      parameters: { sampleRows: string[][] };
      features: { ok: boolean; sampleRows: string[][] };
      bom: { sampleRows: string[][] };
      mass: { ok: boolean; sampleRows: string[][] };
      exports: { ok: boolean; sampleRows: string[][] };
      dryRunSync: { ok: boolean; runCount: number; runIds: string[]; runStatuses: string[]; firstRunStatus?: string };
      writeback: { ok: boolean; firstWrite?: { status?: string; dryRun?: boolean } | null };
      regenerate: { ok: boolean; firstWrite?: { status?: string; dryRun?: boolean } | null };
      export: { ok: boolean; firstWrite?: { status?: string; dryRun?: boolean } | null };
      igesExport: { ok: boolean; firstWrite?: { status?: string; dryRun?: boolean } | null };
      stlExport: { ok: boolean; firstWrite?: { status?: string; dryRun?: boolean } | null };
      stlAsciiExport: { ok: boolean; firstWrite?: { status?: string; dryRun?: boolean } | null };
    };

    assert.equal(smoke.ok, true);
    assert.ok(smoke.discovered.objectRefs.includes("parameters:active"));
    assert.ok(smoke.discovered.objectRefs.includes("exports:"));
    assert.deepEqual(smoke.parameters.sampleRows[0], ["MATERIAL", "AL6061"]);
    assert.equal(smoke.features.ok, true);
    assert.ok(smoke.features.sampleRows.length > 0);
    assert.deepEqual(smoke.bom.sampleRows[0], ["BASE_PLATE.PRT", "1"]);
    assert.equal(smoke.mass.ok, true);
    assert.ok(smoke.mass.sampleRows.length > 0);
    assert.equal(smoke.exports.ok, true);
    assert.deepEqual(smoke.exports.sampleRows[0], ["result:export-step", "STEP export", "export_format"]);
    assert.equal(smoke.dryRunSync.ok, true);
    assert.equal(smoke.dryRunSync.runCount, 4);
    assert.deepEqual(smoke.dryRunSync.runIds, [CREO_MODEL_SYNC_ID, CREO_PARAMETER_SYNC_ID, CREO_BOM_SYNC_ID, CREO_RESULTS_SYNC_ID]);
    assert.deepEqual(smoke.dryRunSync.runStatuses, ["completed", "completed", "completed", "completed"]);
    assert.equal(smoke.dryRunSync.firstRunStatus, "completed");
    assert.equal(smoke.writeback.ok, true);
    assert.equal(smoke.writeback.firstWrite?.status, "completed");
    assert.equal(smoke.writeback.firstWrite?.dryRun, true);
    assert.equal(smoke.regenerate.ok, true);
    assert.equal(smoke.regenerate.firstWrite?.status, "completed");
    assert.equal(smoke.regenerate.firstWrite?.dryRun, true);
    assert.equal(smoke.export.ok, true);
    assert.equal(smoke.export.firstWrite?.status, "completed");
    assert.equal(smoke.export.firstWrite?.dryRun, true);
    assert.equal(smoke.igesExport.ok, true);
    assert.equal(smoke.igesExport.firstWrite?.status, "completed");
    assert.equal(smoke.igesExport.firstWrite?.dryRun, true);
    assert.equal(smoke.stlExport.ok, true);
    assert.equal(smoke.stlExport.firstWrite?.status, "completed");
    assert.equal(smoke.stlExport.firstWrite?.dryRun, true);
    assert.equal(smoke.stlAsciiExport.ok, true);
    assert.equal(smoke.stlAsciiExport.firstWrite?.status, "completed");
    assert.equal(smoke.stlAsciiExport.firstWrite?.dryRun, true);
  });
});
