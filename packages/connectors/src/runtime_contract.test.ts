import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  connectorManifestFixture,
  connectorRuntimeImplementedOperations,
  validateConnectorRuntimeContract,
  type DataConnectionConnectorRuntime
} from "./runtime_contract.js";

describe("connector runtime contract", () => {
  it("accepts a connector-package runtime with matching manifest operations", () => {
    const runtime: DataConnectionConnectorRuntime = {
      manifest: connectorManifestFixture(),
      testConnection: (request) => ({
        ok: true,
        kind: "data_connection_connector_response",
        generatedAt: "2026-06-13T00:00:00.000Z",
        connectorId: request.connectorId,
        sourceTypeId: request.sourceTypeId,
        operation: "testConnection",
        diagnostics: [],
        status: "ready",
        summary: "Fixture connector is reachable."
      })
    };

    assert.deepEqual(connectorRuntimeImplementedOperations(runtime), ["testConnection"]);
    assert.deepEqual(validateConnectorRuntimeContract(runtime), {
      ok: true,
      operations: ["testConnection"],
      gaps: []
    });
  });

  it("rejects API-adapter placement in heavy runtime packages", () => {
    const runtime: DataConnectionConnectorRuntime = {
      manifest: connectorManifestFixture({
        runtime: {
          placement: "api_adapter",
          adapterId: "bad.connector"
        }
      }),
      testConnection: () => ({
        ok: true,
        kind: "data_connection_connector_response",
        generatedAt: "2026-06-13T00:00:00.000Z",
        connectorId: "bad.connector",
        sourceTypeId: "test-source",
        operation: "testConnection",
        diagnostics: [],
        status: "ready",
        summary: "Should not matter."
      })
    };

    assert.deepEqual(validateConnectorRuntimeContract(runtime).gaps, [
      "Connector test.connector runtime placement api_adapter is not allowed for heavy runtime packages."
    ]);
  });

  it("flags manifest and runtime operation drift", () => {
    const runtime: DataConnectionConnectorRuntime = {
      manifest: connectorManifestFixture({
        operations: ["testConnection", "discoverSources"]
      }),
      testConnection: () => ({
        ok: true,
        kind: "data_connection_connector_response",
        generatedAt: "2026-06-13T00:00:00.000Z",
        connectorId: "test.connector",
        sourceTypeId: "test-source",
        operation: "testConnection",
        diagnostics: [],
        status: "ready",
        summary: "Fixture connector is reachable."
      })
    };

    assert.deepEqual(validateConnectorRuntimeContract(runtime).gaps, [
      "Connector test.connector declares discoverSources but runtime does not implement it."
    ]);
  });
});
