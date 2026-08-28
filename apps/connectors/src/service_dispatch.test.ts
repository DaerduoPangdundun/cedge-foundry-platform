import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createConnectorServiceRuntime } from "./service_dispatch.js";
import { createDassaultConnectorServiceRuntime } from "./vendors/dassault/service.js";

describe("connector service runtime dispatch", () => {
  it("validates and dispatches a service-hosted connector runtime", async () => {
    const service = createConnectorServiceRuntime(createDassaultConnectorServiceRuntime());

    assert.deepEqual(service.validate(), {
      ok: true,
      operations: ["testConnection", "discoverSources"],
      gaps: []
    });

    const response = await service.dispatch({
      operation: "testConnection",
      connectorId: "dassault.3dexperience",
      sourceTypeId: "dassault-3dexperience"
    });

    assert.equal(response.ok, false);
    assert.equal(response.operation, "testConnection");
    assert.match(response.diagnostics[0]?.message ?? "", /runtime scaffold/);
  });

  it("blocks requests for a different connector id", async () => {
    const service = createConnectorServiceRuntime(createDassaultConnectorServiceRuntime());
    const response = await service.dispatch({
      operation: "discoverSources",
      connectorId: "other.connector",
      sourceTypeId: "dassault-3dexperience"
    });

    assert.equal(response.ok, false);
    assert.equal(response.operation, "discoverSources");
    assert.equal(response.diagnostics[0]?.code, "connector.request.mismatch");
  });
});
