import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  CREO_CONNECTOR_ID,
  CREO_MODEL_SYNC_ID,
  CREO_RESULTS_SYNC_ID,
  CREO_SOURCE_TYPE_ID,
  creoConnectorManifest,
  matlabConnectorManifest,
  runMatlabConnectorServiceSmoke,
  startMatlabConnectorService
} from "./index.js";

describe("connector service public exports", () => {
  it("exposes MATLAB operator entrypoints through the package index", async () => {
    const manifest = matlabConnectorManifest();
    const smoke = await runMatlabConnectorServiceSmoke({
      assumeRunning: true,
      variableName: "controllerGain",
      limit: 2
    }) as {
      ok: boolean;
      variable: { sampleRows: string[][] };
    };

    assert.equal(manifest.id, "platform.matlab");
    assert.equal(typeof startMatlabConnectorService, "function");
    assert.equal(smoke.ok, true);
    assert.deepEqual(smoke.variable.sampleRows, [["1", "1.25"], ["2", "0.80"]]);
  });

  it("exposes Creo heavy connector entrypoints and stable sync ids through the package index", () => {
    const manifest = creoConnectorManifest();

    assert.equal(CREO_CONNECTOR_ID, "platform.creo");
    assert.equal(CREO_SOURCE_TYPE_ID, "ptc-creo");
    assert.equal(CREO_MODEL_SYNC_ID, "sync-creo-model-structure");
    assert.equal(CREO_RESULTS_SYNC_ID, "sync-creo-derived-results");
    assert.equal(manifest.runtime.placement, "connector_service");
    assert.ok(manifest.capabilities.includes("native_cad_bridge"));
  });
});
