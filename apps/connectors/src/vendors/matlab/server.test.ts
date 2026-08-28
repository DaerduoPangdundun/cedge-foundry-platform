import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import { afterEach, describe, it } from "node:test";
import type { StartedConnectorServiceServer } from "../../service_server.js";
import { MATLAB_CONNECTOR_ID, MATLAB_SOURCE_TYPE_ID } from "./service.js";
import { startMatlabConnectorService } from "./server.js";

let started: StartedConnectorServiceServer | undefined;
let bridge: { url: string; requests: Array<Record<string, unknown>>; close(): Promise<void> } | undefined;

afterEach(async () => {
  if (started) {
    await started.close();
    started = undefined;
  }
  if (bridge) {
    await bridge.close();
    bridge = undefined;
  }
  delete process.env.MATLAB_PYTHON_BRIDGE_URL;
  delete process.env.MATLAB_CONNECTOR_SERVICE_PORT;
});

describe("MATLAB connector service server", () => {
  it("starts the HTTP service boundary and dispatches preview requests through the Python bridge", async () => {
    bridge = await startJsonBridge((body) => ({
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
      rows: [["1", "bridge:0.12"]],
      rowCount: 1,
      masked: true
    }));
    process.env.MATLAB_PYTHON_BRIDGE_URL = bridge.url;
    process.env.MATLAB_CONNECTOR_SERVICE_PORT = "0";

    started = await startMatlabConnectorService();

    const healthResponse = await fetch(`${started.url}/health`);
    const health = await healthResponse.json();
    assert.equal(healthResponse.status, 200);
    assert.equal(health.connectorId, MATLAB_CONNECTOR_ID);
    assert.equal(health.sourceTypeId, MATLAB_SOURCE_TYPE_ID);

    const response = await fetch(`${started.url}/dispatch`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        operation: "previewRecords",
        connectorId: MATLAB_CONNECTOR_ID,
        sourceTypeId: MATLAB_SOURCE_TYPE_ID,
        objectRef: "workspace:measuredSignal",
        fieldNames: ["Index", "Value"],
        limit: 2
      })
    });
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.kind, "data_connection_connector_response");
    assert.equal(body.operation, "previewRecords");
    assert.deepEqual(body.rows, [["1", "bridge:0.12"]]);
    assert.equal(bridge.requests[0]?.operation, "previewRecords");
    assert.equal(bridge.requests[0]?.objectRef, "workspace:measuredSignal");
  });
});

async function startJsonBridge(
  handler: (body: Record<string, unknown>) => Record<string, unknown>
): Promise<{ url: string; requests: Array<Record<string, unknown>>; close(): Promise<void> }> {
  const requests: Array<Record<string, unknown>> = [];
  const server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
    request.on("end", () => {
      const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {};
      requests.push(body);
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
    requests,
    close: () => closeServer(server)
  };
}

function closeServer(server: Server): Promise<void> {
  return new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  });
}
