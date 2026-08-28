import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createPlatformSimulationService } from "../../platform/simulation/platform_simulation.js";
import { createPlatformCoreSimulationProfileRuntime } from "./platform_core_simulation_profiles.js";

describe("platform core simulation profile runtime", () => {
  it("freezes a canonical manual profile binding and commits manual ledger output", async () => {
    const profiles = createPlatformCoreSimulationProfileRuntime();
    const simulation = createPlatformSimulationService({
      adapters: { tickRunner: profiles.tickRunner },
      profileRegistry: profiles.registry
    });
    const scenario = await simulation.createScenario({
      scenarioId: "manual-scenario",
      name: "Manual",
      profile: "throughput",
      parameters: { b: 2, a: 1 }
    });
    const run = await simulation.createRun(scenario.scenario.scenarioId, { runId: "manual-run" });

    assert.deepEqual(simulation.capabilities().profiles?.map((profile) => profile.profileId), [
      "custom.manual/v1",
      "town.resource_network/v1"
    ]);
    assert.equal(run.run.profile, "throughput");
    assert.equal(run.run.profileBinding?.profileId, "custom.manual/v1");
    assert.equal(run.run.rulePackId, "simulation.manual");
    assert.match(run.run.profileBinding?.parametersHash ?? "", /^sha256:[a-f0-9]{64}$/);

    const tick = await simulation.advanceRunTick(run.run.runId, {
      events: [{ eventType: "pipeline.queue.observed", payload: { count: 1 } }]
    });
    assert.equal(tick.events[0]?.eventType, "pipeline.queue.observed");
    assert.equal(tick.tick.diagnostics?.[0]?.code, "simulation.manual.tick");
  });

  it("fails scenario creation when the profile is not registered", async () => {
    const profiles = createPlatformCoreSimulationProfileRuntime();
    const simulation = createPlatformSimulationService({
      adapters: { tickRunner: profiles.tickRunner },
      profileRegistry: profiles.registry
    });
    await assert.rejects(
      () => simulation.createScenario({
        scenarioId: "unknown-scenario",
        name: "Unknown",
        profile: "unknown.domain/v1"
      }),
      /profile is not registered/
    );
  });
});
