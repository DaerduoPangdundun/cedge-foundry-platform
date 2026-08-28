import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import type { StartedConnectorServiceServer } from "../../service_server.js";
import { startDassaultConnectorService } from "./server.js";

let started: StartedConnectorServiceServer | undefined;
const originalHost = process.env.DASSAULT_CONNECTOR_SERVICE_HOST;
const originalPort = process.env.DASSAULT_CONNECTOR_SERVICE_PORT;

afterEach(async () => {
  if (started) {
    await started.close();
    started = undefined;
  }
  if (originalHost === undefined) delete process.env.DASSAULT_CONNECTOR_SERVICE_HOST;
  else process.env.DASSAULT_CONNECTOR_SERVICE_HOST = originalHost;
  if (originalPort === undefined) delete process.env.DASSAULT_CONNECTOR_SERVICE_PORT;
  else process.env.DASSAULT_CONNECTOR_SERVICE_PORT = originalPort;
});

describe("Dassault connector service server", () => {
  it("starts the Dassault runtime behind the connector service HTTP boundary", async () => {
    process.env.DASSAULT_CONNECTOR_SERVICE_HOST = "127.0.0.1";
    process.env.DASSAULT_CONNECTOR_SERVICE_PORT = "0";
    started = await startDassaultConnectorService();

    const manifestResponse = await fetch(`${started.url}/manifest`);
    const manifest = await manifestResponse.json();
    assert.equal(manifestResponse.status, 200);
    assert.equal(manifest.manifest.id, "dassault.3dexperience");

    const response = await fetch(`${started.url}/dispatch`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        operation: "testConnection",
        connectorId: "dassault.3dexperience",
        sourceTypeId: "dassault-3dexperience"
      })
    });
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.operation, "testConnection");
    assert.equal(body.diagnostics[0]?.code, "dassault.runtime.scaffold");
  });
});
