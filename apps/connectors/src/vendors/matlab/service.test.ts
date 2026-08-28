import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import { describe, it } from "node:test";
import { createConnectorServiceRuntime } from "../../service_dispatch.js";
import {
  createMatlabConnectorServiceRuntime,
  MATLAB_CONNECTOR_ID,
  MATLAB_SOURCE_TYPE_ID,
  MATLAB_WORKSPACE_SYNC_ID
} from "./service.js";
import { runMatlabConnectorServiceSmoke } from "./smoke.js";

describe("MATLAB connector service scaffold", () => {
  it("validates the connector service runtime contract", () => {
    const runtime = createMatlabConnectorServiceRuntime();
    const service = createConnectorServiceRuntime(runtime);
    const validation = service.validate();

    assert.equal(validation.ok, true);
    assert.deepEqual(validation.gaps, []);
    assert.ok(validation.operations.includes("runSync"));
    assert.ok(runtime.manifest.capabilities.includes("controlled_computation"));
    assert.ok(runtime.manifest.governance.writebackPolicy.includes("controlled computations"));
  });

  it("discovers MATLAB object refs and returns workspace preview rows", async () => {
    const service = createConnectorServiceRuntime(createMatlabConnectorServiceRuntime({
      assumeRunning: true,
      previewLimit: 10
    }));

    const discovered = await service.dispatch({
      operation: "discoverSources",
      connectorId: MATLAB_CONNECTOR_ID,
      sourceTypeId: MATLAB_SOURCE_TYPE_ID,
      query: "workspace"
    });
    assert.equal(discovered.operation, "discoverSources");
    assert.equal(discovered.ok, true);
    assert.equal(discovered.sources[0]?.objectRef, "workspace:");
    assert.ok(discovered.sources.some((source) => source.objectRef === "workspace:controllerGain"));

    const preview = await service.dispatch({
      operation: "previewRecords",
      connectorId: MATLAB_CONNECTOR_ID,
      sourceTypeId: MATLAB_SOURCE_TYPE_ID,
      objectRef: "workspace:",
      fieldNames: ["Name", "Class"],
      limit: 2
    });
    assert.equal(preview.operation, "previewRecords");
    assert.deepEqual(preview.fields.map((field) => field.name), ["Name", "Class"]);
    assert.deepEqual(preview.rows[0], ["simInput", "Simulink.SimulationInput"]);

    const variablePreview = await service.dispatch({
      operation: "previewRecords",
      connectorId: MATLAB_CONNECTOR_ID,
      sourceTypeId: MATLAB_SOURCE_TYPE_ID,
      objectRef: "workspace:controllerGain",
      fieldNames: ["Index", "Value"],
      limit: 2
    });
    assert.equal(variablePreview.operation, "previewRecords");
    assert.deepEqual(variablePreview.fields.map((field) => field.name), ["Index", "Value"]);
    assert.deepEqual(variablePreview.rows, [["1", "1.25"], ["2", "0.80"]]);
    assert.equal(variablePreview.rowCount, 3);

    const computations = await service.dispatch({
      operation: "previewRecords",
      connectorId: MATLAB_CONNECTOR_ID,
      sourceTypeId: MATLAB_SOURCE_TYPE_ID,
      objectRef: "computations:",
      fieldNames: ["Calculation", "Input Contract"],
      limit: 5
    });
    assert.equal(computations.operation, "previewRecords");
    assert.deepEqual(computations.fields.map((field) => field.name), ["Calculation", "Input Contract"]);
    assert.deepEqual(computations.rows.map((row) => row[0]), ["matrix_svd_summary", "linear_system_solve"]);
  });

  it("blocks live runSync while allowing dry-run artifact planning", async () => {
    const service = createConnectorServiceRuntime(createMatlabConnectorServiceRuntime({
      assumeRunning: true,
      previewLimit: 10
    }));

    const dryRunStream = await service.dispatchRunSyncStream!({
      operation: "runSync",
      connectorId: MATLAB_CONNECTOR_ID,
      sourceTypeId: MATLAB_SOURCE_TYPE_ID,
      syncIds: [MATLAB_WORKSPACE_SYNC_ID],
      dryRun: true
    });
    const dryRun = dryRunStream.response;
    assert.equal(dryRun.operation, "runSync");
    assert.equal(dryRun.ok, true);
    assert.equal(dryRun.runs[0]?.status, "completed");
    assert.equal(dryRun.runs[0]?.artifacts?.[0]?.kind, "sample_table");
    assert.equal(dryRun.runs[0]?.artifacts?.[0]?.rows, undefined);
    const streamedRows: unknown[] = [];
    for await (const row of dryRunStream.artifacts[0]!.rows) streamedRows.push(row);
    assert.equal(streamedRows.length, dryRun.runs[0]?.artifacts?.[0]?.rowCount);

    const liveStream = await service.dispatchRunSyncStream!({
      operation: "runSync",
      connectorId: MATLAB_CONNECTOR_ID,
      sourceTypeId: MATLAB_SOURCE_TYPE_ID,
      syncIds: [MATLAB_WORKSPACE_SYNC_ID],
      dryRun: false
    });
    const live = liveStream.response;
    assert.equal(live.operation, "runSync");
    assert.equal(live.ok, false);
    assert.equal(live.runs[0]?.status, "blocked");
    assert.deepEqual(liveStream.artifacts, []);
  });

  it("rejects unknown MATLAB sync ids instead of treating them as result snapshots", async () => {
    const service = createConnectorServiceRuntime(createMatlabConnectorServiceRuntime({
      assumeRunning: true,
      previewLimit: 10
    }));

    const streamed = await service.dispatchRunSyncStream!({
      operation: "runSync",
      connectorId: MATLAB_CONNECTOR_ID,
      sourceTypeId: MATLAB_SOURCE_TYPE_ID,
      syncIds: ["sync-matlab-not-real"],
      dryRun: true
    });

    const response = streamed.response;
    assert.equal(response.operation, "runSync");
    assert.equal(response.ok, false);
    assert.deepEqual(response.runs, []);
    assert.equal(response.diagnostics.some((diagnostic) => diagnostic.code === "matlab.sync.unknown_sync_id"), true);
    assert.deepEqual(streamed.artifacts, []);
  });

  it("runs known MATLAB sync ids while reporting unknown ids in mixed requests", async () => {
    const service = createConnectorServiceRuntime(createMatlabConnectorServiceRuntime({
      assumeRunning: true,
      previewLimit: 10
    }));

    const streamed = await service.dispatchRunSyncStream!({
      operation: "runSync",
      connectorId: MATLAB_CONNECTOR_ID,
      sourceTypeId: MATLAB_SOURCE_TYPE_ID,
      syncIds: [MATLAB_WORKSPACE_SYNC_ID, "sync-matlab-not-real"],
      dryRun: true
    });

    const response = streamed.response;
    assert.equal(response.operation, "runSync");
    assert.equal(response.ok, true);
    assert.deepEqual(response.runs.map((run) => run.syncId), [MATLAB_WORKSPACE_SYNC_ID]);
    assert.equal(response.diagnostics.some((diagnostic) => diagnostic.code === "matlab.sync.unknown_sync_id"), true);
    assert.equal(streamed.artifacts.length, 1);
  });

  it("plans MATLAB workspace writeback dry-runs and blocks live writes without the Python bridge", async () => {
    const service = createConnectorServiceRuntime(createMatlabConnectorServiceRuntime({
      assumeRunning: true,
      previewLimit: 10
    }));

    const dryRun = await service.dispatch({
      operation: "writeBackRecords",
      connectorId: MATLAB_CONNECTOR_ID,
      sourceTypeId: MATLAB_SOURCE_TYPE_ID,
      objectRef: "workspace:",
      action: "update",
      dryRun: true,
      records: [{
        fields: { variableName: "controllerGain", value: [1.25, 0.8, 0.05] }
      }]
    });
    const live = await service.dispatch({
      operation: "writeBackRecords",
      connectorId: MATLAB_CONNECTOR_ID,
      sourceTypeId: MATLAB_SOURCE_TYPE_ID,
      objectRef: "workspace:",
      action: "update",
      dryRun: false,
      records: [{
        fields: { variableName: "controllerGain", value: 1.25 }
      }]
    });

    assert.equal(dryRun.operation, "writeBackRecords");
    assert.equal(dryRun.ok, true);
    assert.equal(dryRun.writes[0]?.objectRef, "workspace:controllerGain");
    assert.equal(dryRun.writes[0]?.status, "completed");
    assert.equal(live.operation, "writeBackRecords");
    assert.equal(live.ok, false);
    assert.equal(live.writes[0]?.status, "blocked");
    assert.equal(live.writes[0]?.blockers.some((blocker) => blocker.includes("MATLAB_PYTHON_BRIDGE_URL")), true);
  });

  it("plans controlled MATLAB computations as writeback dry-runs", async () => {
    const service = createConnectorServiceRuntime(createMatlabConnectorServiceRuntime({
      assumeRunning: true,
      previewLimit: 10
    }));

    const compute = await service.dispatch({
      operation: "writeBackRecords",
      connectorId: MATLAB_CONNECTOR_ID,
      sourceTypeId: MATLAB_SOURCE_TYPE_ID,
      objectRef: "workspace:",
      action: "compute",
      dryRun: true,
      records: [{
        fields: {
          variableName: "foundryInputMatrix",
          resultVariableName: "foundryMatrixSummary",
          calculation: "matrix_svd_summary",
          value: [[1, 2], [3, 4]]
        }
      }]
    });
    const unsupported = await service.dispatch({
      operation: "writeBackRecords",
      connectorId: MATLAB_CONNECTOR_ID,
      sourceTypeId: MATLAB_SOURCE_TYPE_ID,
      objectRef: "workspace:",
      action: "compute",
      dryRun: true,
      records: [{
        fields: {
          variableName: "foundryInputMatrix",
          resultVariableName: "foundryMatrixSummary",
          calculation: "eval_untrusted_script",
          value: [[1, 2], [3, 4]]
        }
      }]
    });

    assert.equal(compute.operation, "writeBackRecords");
    assert.equal(compute.ok, true);
    assert.equal(compute.action, "compute");
    assert.equal(compute.writes[0]?.recordId, "foundryMatrixSummary");
    assert.equal(compute.writes[0]?.objectRef, "workspace:foundryMatrixSummary");
    assert.equal(compute.writes[0]?.status, "completed");
    assert.match(compute.writes[0]?.detail ?? "", /matrix_svd_summary/);
    assert.equal(unsupported.operation, "writeBackRecords");
    assert.equal(unsupported.ok, false);
    assert.equal(unsupported.writes[0]?.status, "blocked");
    assert.equal(unsupported.writes[0]?.blockers.some((blocker) => blocker.includes("Unsupported MATLAB calculation")), true);
  });

  it("runs the local MATLAB connector service smoke flow", async () => {
    const smoke = await runMatlabConnectorServiceSmoke({
      assumeRunning: true,
      variableName: "controllerGain",
      limit: 2
    }) as {
      ok: boolean;
      discovered: { objectRefs: string[] };
      workspace: { sampleRows: string[][] };
      variable: { sampleRows: string[][] };
      computations: { ok: boolean; rowCount: number; sampleRows: string[][] };
      dryRunSync: { ok: boolean; firstRunStatus?: string; firstArtifact?: { kind?: string } | null };
      results: { ok: boolean; rowCount: number; sampleRows: string[][] };
    };

    assert.equal(smoke.ok, true);
    assert.ok(smoke.discovered.objectRefs.includes("workspace:controllerGain"));
    assert.deepEqual(smoke.workspace.sampleRows[0], ["simInput", "Simulink.SimulationInput"]);
    assert.deepEqual(smoke.variable.sampleRows, [["1", "1.25"], ["2", "0.80"]]);
    assert.equal(smoke.computations.ok, true);
    assert.deepEqual(smoke.computations.sampleRows.map((row) => row[0]), ["matrix_svd_summary", "linear_system_solve"]);
    assert.equal(smoke.dryRunSync.ok, true);
    assert.equal(smoke.dryRunSync.firstRunStatus, "completed");
    assert.equal(smoke.dryRunSync.firstArtifact?.kind, "sample_table");
    assert.equal(smoke.results.ok, true);
    assert.ok(smoke.results.rowCount >= 1);
  });

  it("dispatches through the Python bridge when a bridge URL is configured", async () => {
    let writebackArtifactRows: string[][] = [];
    const bridge = await startJsonBridge((body) => {
      const common = {
        ok: true,
        kind: "data_connection_connector_response",
        generatedAt: "2026-06-23T00:00:00.000Z",
        connectorId: body.connectorId,
        sourceTypeId: body.sourceTypeId,
        diagnostics: []
      };
      if (body.operation === "previewRecords" && body.objectRef === "workspace:measuredSignal") {
        return {
          ...common,
          operation: "previewRecords",
          fields: [
            { name: "Index", type: "CHAR", origin: "MATLAB variable preview", linked: 4, sourceField: "index" },
            { name: "Value", type: "CHAR", origin: "MATLAB variable preview", linked: 4, sourceField: "value" }
          ],
          rows: [["1", "measuredSignal:0.12"]],
          rowCount: 1,
          masked: true
        };
      }
      if (body.operation === "previewRecords" && body.objectRef === "results:") {
        return {
          ...common,
          operation: "previewRecords",
          fields: [
            { name: "Name", type: "CHAR", origin: "MATLAB results", linked: 3, sourceField: "name" },
            { name: "Rows", type: "DOUBLE", origin: "MATLAB results", linked: 2, sourceField: "rows" },
            { name: "URI", type: "CHAR", origin: "MATLAB results", linked: 1, sourceField: "uri" }
          ],
          rows: writebackArtifactRows,
          rowCount: writebackArtifactRows.length,
          masked: true
        };
      }
      if (body.operation === "writeBackRecords") {
        writebackArtifactRows = [[
          "MATLAB writeback controllerGain",
          "1",
          "C:\\tmp\\matlab-writeback-controllerGain.json"
        ]];
        return {
          ...common,
          operation: "writeBackRecords",
          action: body.action,
          dryRun: body.dryRun ?? true,
          writes: [{
            recordId: "controllerGain",
            objectRef: "workspace:controllerGain",
            status: "completed",
            dryRun: body.dryRun ?? true,
            detail: "MATLAB update wrote workspace:controllerGain; result artifact exported.",
            blockers: []
          }]
        };
      }
      return {
        ...common,
        operation: "discoverSources",
        sources: [{
          objectRef: "workspace:",
          name: "Python bridge workspace",
          type: "matlab_workspace"
        }]
      };
    });
    try {
      const service = createConnectorServiceRuntime(createMatlabConnectorServiceRuntime({
        pythonBridgeUrl: bridge.url,
        assumeRunning: false,
        previewLimit: 10
      }));

      const discovered = await service.dispatch({
        operation: "discoverSources",
        connectorId: MATLAB_CONNECTOR_ID,
        sourceTypeId: MATLAB_SOURCE_TYPE_ID,
        query: "workspace"
      });

      assert.equal(discovered.operation, "discoverSources");
      assert.equal(discovered.ok, true);
      assert.equal(discovered.sources[0]?.name, "Python bridge workspace");

      const preview = await service.dispatch({
        operation: "previewRecords",
        connectorId: MATLAB_CONNECTOR_ID,
        sourceTypeId: MATLAB_SOURCE_TYPE_ID,
        objectRef: "workspace:measuredSignal",
        fieldNames: ["Index", "Value"],
        limit: 2
      });

      assert.equal(preview.operation, "previewRecords");
      assert.equal(preview.ok, true);
      assert.deepEqual(preview.fields.map((field) => field.name), ["Index", "Value"]);
      assert.deepEqual(preview.rows, [["1", "measuredSignal:0.12"]]);

      const writeback = await service.dispatch({
        operation: "writeBackRecords",
        connectorId: MATLAB_CONNECTOR_ID,
        sourceTypeId: MATLAB_SOURCE_TYPE_ID,
        objectRef: "workspace:",
        action: "update",
        dryRun: false,
        records: [{
          fields: { variableName: "controllerGain", value: 1.25 }
        }]
      });

      assert.equal(writeback.operation, "writeBackRecords");
      assert.equal(writeback.ok, true);
      assert.equal(writeback.writes[0]?.objectRef, "workspace:controllerGain");

      const results = await service.dispatch({
        operation: "previewRecords",
        connectorId: MATLAB_CONNECTOR_ID,
        sourceTypeId: MATLAB_SOURCE_TYPE_ID,
        objectRef: "results:",
        fieldNames: ["Name", "Rows", "URI"],
        limit: 5
      });

      assert.equal(results.operation, "previewRecords");
      assert.equal(results.ok, true);
      assert.deepEqual(results.rows[0], [
        "MATLAB writeback controllerGain",
        "1",
        "C:\\tmp\\matlab-writeback-controllerGain.json"
      ]);
    } finally {
      await bridge.close();
    }
  });

  it("marks Python bridge invalid responses as failed instead of scaffold-successful", async () => {
    const bridge = await startJsonBridge(() => ({
      ok: true,
      kind: "not_a_connector_response"
    }));
    try {
      const service = createConnectorServiceRuntime(createMatlabConnectorServiceRuntime({
        pythonBridgeUrl: bridge.url,
        assumeRunning: true,
        previewLimit: 10
      }));

      const discovered = await service.dispatch({
        operation: "discoverSources",
        connectorId: MATLAB_CONNECTOR_ID,
        sourceTypeId: MATLAB_SOURCE_TYPE_ID,
        query: "workspace"
      });
      const preview = await service.dispatch({
        operation: "previewRecords",
        connectorId: MATLAB_CONNECTOR_ID,
        sourceTypeId: MATLAB_SOURCE_TYPE_ID,
        objectRef: "workspace:",
        fieldNames: ["Name"],
        limit: 1
      });
      const connection = await service.dispatch({
        operation: "testConnection",
        connectorId: MATLAB_CONNECTOR_ID,
        sourceTypeId: MATLAB_SOURCE_TYPE_ID
      });

      assert.equal(discovered.operation, "discoverSources");
      assert.equal(discovered.ok, false);
      assert.equal(discovered.diagnostics[0]?.code, "matlab.python_bridge.invalid_response");
      assert.ok(discovered.sources.some((source) => source.objectRef === "workspace:"));
      assert.equal(preview.operation, "previewRecords");
      assert.equal(preview.ok, false);
      assert.equal(preview.diagnostics[0]?.code, "matlab.python_bridge.invalid_response");
      assert.deepEqual(preview.rows, [["simInput"]]);
      assert.equal(connection.operation, "testConnection");
      assert.equal(connection.ok, false);
      assert.equal(connection.status, "blocked");
      assert.match(connection.summary, /Python bridge is configured/);
    } finally {
      await bridge.close();
    }
  });

  it("aborts a stalled Python bridge response at the configured deadline", async () => {
    const server = createServer((_request, _response) => {
      // Deliberately leave the response open so the runtime deadline must abort it.
    });
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", () => {
        server.off("error", reject);
        resolve();
      });
    });
    const address = server.address();
    assert(address && typeof address !== "string");
    try {
      const service = createConnectorServiceRuntime(createMatlabConnectorServiceRuntime({
        pythonBridgeUrl: `http://127.0.0.1:${address.port}`,
        pythonBridgeTimeoutMs: 10,
        assumeRunning: true,
        previewLimit: 10
      }));

      const connection = await service.dispatch({
        operation: "testConnection",
        connectorId: MATLAB_CONNECTOR_ID,
        sourceTypeId: MATLAB_SOURCE_TYPE_ID
      });

      assert.equal(connection.ok, false);
      assert.equal(connection.diagnostics[0]?.code, "matlab.python_bridge.request_failed");
      assert.match(connection.diagnostics[0]?.message ?? "", /abort/i);
    } finally {
      await closeServer(server);
    }
  });
});

async function startJsonBridge(
  handler: (body: Record<string, unknown>) => Record<string, unknown>
): Promise<{ url: string; close(): Promise<void> }> {
  const server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
    request.on("end", () => {
      const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {};
      const payload = Buffer.from(JSON.stringify(handler(body)), "utf8");
      response.writeHead(200, {
        "content-type": "application/json",
        "content-length": payload.length
      });
      response.end(payload);
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      server.off("error", reject);
      resolve();
    });
  });
  const address = server.address();
  assert(address && typeof address !== "string");
  return {
    url: `http://127.0.0.1:${address.port}`,
    close: () => closeServer(server)
  };
}

function closeServer(server: Server): Promise<void> {
  return new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  });
}
