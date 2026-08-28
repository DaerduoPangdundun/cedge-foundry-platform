import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import { describe, it } from "node:test";
import { createMatlabConnectorAdapter, matlabConnectorManifest } from "./adapter.js";
import { MATLAB_ICON_URL, MATLAB_SOURCE_TYPE_ID } from "./matlab_connector_config.js";
import { createDataConnectionConnectorRegistry } from "../registry.js";

describe("MATLAB connector adapter", () => {
  it("declares a service-hosted heavy runtime without registry gaps", () => {
    const connector = createMatlabConnectorAdapter();
    const registry = createDataConnectionConnectorRegistry({ adapters: [connector] });

    assert.equal(connector.manifest.id, "platform.matlab");
    assert.equal(connector.manifest.sourceTypeId, MATLAB_SOURCE_TYPE_ID);
    assert.equal(connector.manifest.runtime.placement, "connector_service");
    assert.deepEqual(registry.gaps, []);
    assert.ok(connector.manifest.operations.includes("runSync"));
    assert.ok(connector.manifest.operations.includes("writeBackRecords"));
    assert.ok(connector.manifest.capabilities.includes("controlled_computation"));
  });

  it("contributes planned catalog metadata before the service URL is configured", async () => {
    const connector = createMatlabConnectorAdapter();
    const catalog = await connector.catalog("2026-06-23T00:00:00.000Z");

    assert.equal(catalog.sourceTypes[0]?.id, MATLAB_SOURCE_TYPE_ID);
    assert.equal(catalog.sourceTypes[0]?.iconUrl, MATLAB_ICON_URL);
    assert.deepEqual(catalog.sourceTypes[0]?.capabilities.slice(0, 3), ["Workspace variables", "Workspace writeback", "Controlled computations"]);
    assert.equal(catalog.sourceTypes[0]?.displayOrder, 3.5);
    assert.equal(catalog.sources[0]?.id, "source-matlab-engine");
    assert.equal(catalog.sources[0]?.iconUrl, MATLAB_ICON_URL);
    assert.equal(catalog.sources[0]?.status, "planned");
    assert.ok(catalog.sources[0]?.capabilities.includes("controlled computation"));
    assert.deepEqual(catalog.sources[0]?.objectRefs, ["workspace:", "computations:", "scripts:", "results:"]);
    assert.equal(catalog.governance.writebackPolicy.includes("controlled computations"), true);
    assert.ok(catalog.governance.audit.includes("connector.writeBackRecords"));
    assert.equal(catalog.syncs.length, 2);
  });

  it("exposes scaffold object refs and controlled computations before the service URL is configured", async () => {
    const connector = createMatlabConnectorAdapter();
    const discovered = await connector.discoverSources?.({
      operation: "discoverSources",
      connectorId: "platform.matlab",
      sourceTypeId: MATLAB_SOURCE_TYPE_ID,
      limit: 10
    });
    assert.ok(discovered);
    assert.deepEqual(discovered.sources.map((source) => source.objectRef), ["workspace:", "computations:", "scripts:", "results:"]);

    const schema = await connector.inspectSchema?.({
      operation: "inspectSchema",
      connectorId: "platform.matlab",
      sourceTypeId: MATLAB_SOURCE_TYPE_ID,
      objectRef: "computations:"
    });
    assert.ok(schema);
    assert.equal(schema.ok, true);
    assert.deepEqual(schema.schema.map((field) => field.name), ["Calculation", "Name", "Input Contract", "Output Contract", "Result Object Ref"]);

    const preview = await connector.previewRecords?.({
      operation: "previewRecords",
      connectorId: "platform.matlab",
      sourceTypeId: MATLAB_SOURCE_TYPE_ID,
      objectRef: "computations:",
      fieldNames: ["Calculation", "Input Contract"],
      limit: 5
    });
    assert.ok(preview);
    assert.equal(preview.ok, true);
    assert.equal(preview.rowCount, 2);
    assert.deepEqual(preview.rows.map((row) => row[0]), ["matrix_svd_summary", "linear_system_solve"]);
  });

  it("dispatches preview requests through the configured connector service", async () => {
    const service = await startMatlabServiceStub();
    const previous = process.env.MATLAB_CONNECTOR_SERVICE_URL;
    process.env.MATLAB_CONNECTOR_SERVICE_URL = service.url;
    try {
      const connector = createMatlabConnectorAdapter();
      const previewRecords = connector.previewRecords;
      assert.ok(previewRecords);
      const preview = await previewRecords({
        operation: "previewRecords",
        connectorId: "platform.matlab",
        sourceTypeId: MATLAB_SOURCE_TYPE_ID,
        objectRef: "workspace:controllerGain",
        fieldNames: ["Index", "Value"],
        limit: 2
      });

      assert.equal(preview.ok, true);
      assert.deepEqual(preview.fields.map((field) => field.name), ["Index", "Value"]);
      assert.deepEqual(preview.rows, [["1", "1.25"], ["2", "0.80"]]);
      assert.equal(service.requests[0]?.operation, "previewRecords");
      assert.equal(service.requests[0]?.objectRef, "workspace:controllerGain");
    } finally {
      if (previous === undefined) {
        delete process.env.MATLAB_CONNECTOR_SERVICE_URL;
      } else {
        process.env.MATLAB_CONNECTOR_SERVICE_URL = previous;
      }
      await service.close();
    }
  });

  it("blocks writeback when the MATLAB connector service is not configured", async () => {
    const connector = createMatlabConnectorAdapter();
    const writeback = connector.writeback?.execute;
    assert.ok(writeback);

    const response = await writeback({
      operation: "writeBackRecords",
      connectorId: "platform.matlab",
      sourceTypeId: MATLAB_SOURCE_TYPE_ID,
      objectRef: "workspace:",
      action: "update",
      dryRun: true,
      records: [{
        fields: { variableName: "controllerGain", value: 1.25 }
      }]
    });

    assert.equal(response.ok, false);
    assert.equal(response.operation, "writeBackRecords");
    assert.equal(response.writes[0]?.status, "blocked");
    assert.equal(response.diagnostics[0]?.code, "matlab.service.not_configured");
  });
});

async function startMatlabServiceStub(): Promise<{
  url: string;
  requests: Array<Record<string, unknown>>;
  close(): Promise<void>;
}> {
  const requests: Array<Record<string, unknown>> = [];
  const server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
    request.on("end", () => {
      if (request.url === "/manifest") {
        writeJson(response, {
          ok: true,
          kind: "connector_service_manifest",
          generatedAt: "2026-06-23T00:00:00.000Z",
          manifest: matlabConnectorManifest()
        });
        return;
      }
      const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {};
      requests.push(body);
      writeJson(response, {
        ok: true,
        kind: "data_connection_connector_response",
        generatedAt: "2026-06-23T00:00:00.000Z",
        connectorId: body.connectorId,
        sourceTypeId: body.sourceTypeId,
        operation: body.operation,
        diagnostics: [],
        fields: [
          { name: "Index", type: "CHAR", origin: "MATLAB variable preview", linked: 4, sourceField: "index" },
          { name: "Value", type: "CHAR", origin: "MATLAB variable preview", linked: 4, sourceField: "value" }
        ],
        rows: [["1", "1.25"], ["2", "0.80"]],
        rowCount: 3,
        masked: true
      });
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
    requests,
    close: () => closeServer(server)
  };
}

function writeJson(response: import("node:http").ServerResponse, body: Record<string, unknown>): void {
  const payload = Buffer.from(JSON.stringify(body), "utf8");
  response.writeHead(200, {
    "content-type": "application/json",
    "content-length": payload.length
  });
  response.end(payload);
}

function closeServer(server: Server): Promise<void> {
  return new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  });
}
