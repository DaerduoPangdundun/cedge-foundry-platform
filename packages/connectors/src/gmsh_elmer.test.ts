import {strict as assert} from "node:assert";
import {test} from "node:test";
import {gmshElmerManifest} from "#shared/data-connection";
import {validateConnectorRuntimeContract, type DataConnectionConnectorRuntime} from "./runtime_contract.js";

test("Gmsh and Elmer share a read-only heavy worker with governed streaming", () => {
  const manifest = gmshElmerManifest();
  const unused = (): never => { throw Error("fixture only"); };
  const fixture: DataConnectionConnectorRuntime = {manifest, testConnection: unused, discoverSources: unused,
    inspectSchema: unused, previewRecords: unused, planSync: unused, runSyncStream: unused};
  assert.deepEqual(validateConnectorRuntimeContract(fixture).gaps, []);
  assert.equal(manifest.runtime.worker?.type, "foundry_worker");
  assert.equal(manifest.runtime.placement, "connector_service");
  assert.equal(manifest.runtime.artifactTransport, "platform_blob_ndjson_v1");
  assert.ok(!manifest.operations.includes("writeBackRecords"));
  assert.equal(validateConnectorRuntimeContract({...fixture, runSyncStream: undefined}).ok, false);
});
