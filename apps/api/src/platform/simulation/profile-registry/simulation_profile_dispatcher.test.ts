import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { SimulationRun } from "#shared/simulation";
import type { SimulationProfileCapability } from "./simulation_profile.js";
import { createSimulationProfileDispatcher } from "./simulation_profile_dispatcher.js";
import { createSimulationProfileRegistry } from "./simulation_profile_registry.js";
import { simulationProfileParametersHash } from "./simulation_profile_parameters_hash.js";

describe("simulation profile dispatcher", () => {
  it("routes a frozen run to the exact registered capability", async () => {
    const calls: string[] = [];
    const registry = createSimulationProfileRegistry([capability(calls)]);
    const output = await createSimulationProfileDispatcher(registry).advance(input(run()));

    assert.deepEqual(calls, ["run-one"]);
    assert.equal(output.events[0]?.eventType, "maritime.test.completed");
  });

  it("rejects missing and mismatched frozen profile bindings", async () => {
    const dispatcher = createSimulationProfileDispatcher(createSimulationProfileRegistry([capability([])]));

    await assert.rejects(
      () => dispatcher.advance(input(run({ profileBinding: undefined }))),
      /does not carry a frozen profile binding/
    );
    await assert.rejects(
      () => dispatcher.advance(input(run({
        profileBinding: {
          ...run().profileBinding!,
          profileVersion: "2"
        }
      }))),
      /does not match registered profile/
    );
  });

  it("rejects unexplained empty capability output", async () => {
    const base = capability([]);
    const empty: SimulationProfileCapability = {
      ...base,
      tickRunner: {
        mode: "inline",
        async advance() {
          return { diagnostics: [], events: [], metrics: [], statePatches: [] };
        }
      }
    };
    const dispatcher = createSimulationProfileDispatcher(createSimulationProfileRegistry([empty]));

    await assert.rejects(
      () => dispatcher.advance(input(run())),
      /returned an unexplained empty output/
    );
  });

  it("rejects a run whose persisted parameters drift from its frozen hash", async () => {
    const dispatcher = createSimulationProfileDispatcher(createSimulationProfileRegistry([capability([])]));

    await assert.rejects(
      () => dispatcher.advance(input(run({ parameters: { mutated: true } }))),
      /parameters hash does not match frozen profile binding/
    );
  });

  it("rejects a capability output that is outside its declared event contract", async () => {
    const base = capability([]);
    const invalid: SimulationProfileCapability = {
      ...base,
      tickRunner: {
        mode: "inline",
        async advance() {
          return {
            diagnostics: [{ code: "test", message: "done", source: "rule_pack" }],
            events: [{ eventType: "town.policy.recommendation" }],
            metrics: [],
            statePatches: []
          };
        }
      }
    };
    const dispatcher = createSimulationProfileDispatcher(createSimulationProfileRegistry([invalid]));

    await assert.rejects(
      () => dispatcher.advance(input(run())),
      /emitted undeclared event type town\.policy\.recommendation/
    );
  });
});

function capability(calls: string[]): SimulationProfileCapability {
  return {
    manifest: {
      profileId: "maritime.test/v1",
      profileVersion: "1",
      inputSchemaVersion: "1",
      executionMode: "inline",
      rulePack: { id: "maritime.test", version: "1" },
      supportedObjectTypeIds: [],
      eventTypePrefixes: ["maritime."],
      metricKeyPrefixes: ["maritime."],
      allowedActionTypeIds: []
    },
    tickRunner: {
      mode: "inline",
      async advance(input) {
        calls.push(input.run.runId);
        return {
          diagnostics: [{ code: "maritime.test", message: "completed", source: "rule_pack" }],
          events: [{ eventType: "maritime.test.completed", payload: {} }],
          metrics: [],
          statePatches: []
        };
      }
    }
  };
}

function run(patch: Partial<SimulationRun> = {}): SimulationRun {
  return {
    runId: "run-one",
    scenarioId: "scenario-one",
    profile: "maritime.test/v1",
    profileBinding: {
      profileId: "maritime.test/v1",
      profileVersion: "1",
      inputSchemaVersion: "1",
      executionMode: "inline",
      rulePack: { id: "maritime.test", version: "1" },
      parametersHash: simulationProfileParametersHash({})
    },
    rulePackId: "maritime.test",
    status: "created",
    clockMode: "manual",
    currentTick: 0,
    snapshot: {},
    parameters: {},
    createdAt: "2026-07-22T00:00:00.000Z",
    updatedAt: "2026-07-22T00:00:00.000Z",
    ...patch
  };
}

function input(currentRun: SimulationRun) {
  return {
    currentState: [],
    run: currentRun,
    request: {},
    intents: [],
    limits: {
      defaultListLimit: 50,
      maxListLimit: 100,
      maxEventsPerTick: 100,
      maxMetricsPerTick: 100,
      maxStatePatchesPerTick: 100,
      maxRunnerDiagnosticsPerTick: 20,
      maxRunnerDiagnosticMessageLength: 1000,
      maxEventsPerRun: 1000,
      maxMetricsPerRun: 1000,
      maxObjectStatesPerRun: 1000,
      maxRunsPerScenario: 10
    }
  };
}
