import assert from "node:assert/strict";
import test from "node:test";
import { createPlatformDefaultSimulationProfileRuntime } from "./platform_default_simulation_profiles.js";

test("distribution simulation preset composes domain profiles outside core", () => {
  const runtime = createPlatformDefaultSimulationProfileRuntime();
  assert.deepEqual(runtime.registry.list().map((profile) => profile.profileId), [
    "custom.manual/v1",
    "town.resource_network/v1",
    "maritime.port_call_decision/v2",
    "maritime.port_call_resilience/v1"
  ]);
});
