import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { loadSimulationServiceApiKey, simulationServiceApiKeySource } from "./simulation_service_api_key.js";

describe("Simulation service API-key source", () => {
  it("fails closed for absent or ambiguous credential sources", () => {
    const base = { environmentName: "SERVICE_API_KEY", fileName: "SERVICE_API_KEY_FILE" };
    assert.throws(() => simulationServiceApiKeySource(base), /is required/);
    assert.throws(() => simulationServiceApiKeySource({ ...base, environmentValue: "key-a", fileValue: "secret.txt" }), /mutually exclusive/);
  });

  it("loads a bounded read-only-file-compatible token without retaining a path as a credential", async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), "simulation-api-key-"));
    const file = path.join(directory, "api-key");
    try {
      await writeFile(file, "fpat_rotated_key\n", { encoding: "utf8", mode: 0o400 });
      const source = simulationServiceApiKeySource({ environmentName: "SERVICE_API_KEY", fileName: "SERVICE_API_KEY_FILE", fileValue: file });
      assert.deepEqual(source, { kind: "file", path: file });
      assert.equal(await loadSimulationServiceApiKey(source), "fpat_rotated_key");
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});
