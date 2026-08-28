import assert from "node:assert/strict";
import test from "node:test";
import { parseFleetSamplerServiceArgs } from "./run_simulation_worker_fleet_sampler.mjs";

test("parses finite verification cycles without weakening the service defaults", () => {
  const parsed = parseFleetSamplerServiceArgs([
    "--projects=project-a",
    "--coordination-project=project-a",
    "--interval-ms=60000",
    "--lease-ms=120000",
    "--max-cycles=2"
  ]);
  assert.equal(parsed.maxCycles, 2);
  assert.equal(parsed.intervalMs, 60_000);
  assert.throws(() => parseFleetSamplerServiceArgs(["--projects=project-a", "--coordination-project=project-a", "--max-cycles=-1"]), /max-cycles/);
});
