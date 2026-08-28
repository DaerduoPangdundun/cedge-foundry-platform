import assert from "node:assert/strict";
import test from "node:test";
import { parseFleetSamplerArgs } from "./run_simulation_worker_fleet_sampler_once.mjs";

test("parses a bounded explicit sampler deployment configuration", () => {
  assert.deepEqual(parseFleetSamplerArgs([
    "--projects=project-b,project-a,project-a",
    "--coordination-project=project-a",
    "--api=http://127.0.0.1:8790/",
    "--interval-ms=60000",
    "--lease-ms=120000",
    "--owner=node-a"
  ]), {
    api: "http://127.0.0.1:8790",
    coordinationProjectId: "project-a",
    intervalMs: 60000,
    leaseMs: 120000,
    ownerId: "node-a",
    projectIds: ["project-b", "project-a", "project-a"]
  });
  assert.throws(() => parseFleetSamplerArgs([]), /projects/);
  assert.throws(() => parseFleetSamplerArgs(["--projects=project-a"]), /coordination-project/);
  assert.throws(() => parseFleetSamplerArgs([
    "--projects=project-a",
    "--coordination-project=project-a",
    "--metrics-endpoint=https://metrics.example.test/fleet"
  ]), /metrics-allowed-origins/);
});
