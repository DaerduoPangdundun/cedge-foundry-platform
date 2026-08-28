import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { SimulationScenario } from "#shared/simulation";
import { SimulationServiceError } from "../simulation_errors.js";
import type { SimulationProfileCapability } from "./simulation_profile.js";
import { createSimulationProfileRegistry } from "./simulation_profile_registry.js";

describe("simulation profile registry", () => {
  it("resolves canonical ids and explicit aliases to one immutable manifest", () => {
    const registry = createSimulationProfileRegistry([capability("maritime.port_call_decision/v1", ["maritime"])]);

    assert.equal(registry.resolve("maritime")?.capability.manifest.profileId, "maritime.port_call_decision/v1");
    assert.equal(registry.resolve("maritime.port_call_decision/v1")?.requestedProfile, "maritime.port_call_decision/v1");
    assert.equal(registry.resolve("missing"), undefined);
    assert.deepEqual(registry.list().map((manifest) => manifest.profileId), ["maritime.port_call_decision/v1"]);
  });

  it("rejects duplicate canonical or alias identities at startup", () => {
    assert.throws(
      () => createSimulationProfileRegistry([
        capability("town.resource_network/v1", ["city"]),
        capability("maritime.port_call_decision/v1", ["city"])
      ]),
      /profile identity city is registered by both/
    );
  });

  it("freezes manifest versions and the parameters hash into a run binding", () => {
    const registry = createSimulationProfileRegistry([capability("maritime.port_call_decision/v1")]);
    const binding = registry.bindingFor(scenario(), "sha256:parameters");

    assert.deepEqual(binding, {
      profileId: "maritime.port_call_decision/v1",
      profileVersion: "1",
      inputSchemaVersion: "1",
      executionMode: "hybrid",
      rulePack: { id: "maritime.constraints", version: "1" },
      predictionModel: { id: "maritime.baseline", version: "1" },
      solver: { id: "maritime.pareto", version: "1" },
      parametersHash: "sha256:parameters"
    });
  });

  it("fails closed for unregistered profiles rule-pack drift and unsupported actions", () => {
    const registry = createSimulationProfileRegistry([capability("maritime.port_call_decision/v1")]);

    assert.throws(
      () => registry.bindingFor(scenario({ profile: "unknown" }), "sha256:x"),
      (error: unknown) => error instanceof SimulationServiceError && error.status === 422 && /not registered/.test(error.message)
    );
    assert.throws(
      () => registry.bindingFor(scenario({ rulePackId: "wrong" }), "sha256:x"),
      /incompatible with profile/
    );
    assert.throws(
      () => registry.bindingFor(scenario({ allowedActionTypeIds: ["external.write"] }), "sha256:x"),
      /does not allow action types/
    );
  });
});

function capability(profileId: string, aliases: readonly string[] = []): SimulationProfileCapability {
  return {
    manifest: {
      profileId,
      profileVersion: "1",
      aliases,
      inputSchemaVersion: "1",
      executionMode: "hybrid",
      rulePack: { id: "maritime.constraints", version: "1" },
      predictionModel: { id: "maritime.baseline", version: "1" },
      solver: { id: "maritime.pareto", version: "1" },
      supportedObjectTypeIds: ["PortCall"],
      eventTypePrefixes: ["maritime."],
      metricKeyPrefixes: ["maritime."],
      allowedActionTypeIds: ["sg.maritime.request_port_call_readiness_assessment"]
    },
    tickRunner: {
      mode: "inline",
      async advance() {
        return { diagnostics: ["test"], events: [], metrics: [], statePatches: [] };
      }
    }
  };
}

function scenario(patch: Partial<SimulationScenario> = {}): SimulationScenario {
  return {
    scenarioId: "scenario-one",
    name: "Port call",
    profile: "maritime.port_call_decision/v1",
    status: "draft",
    rulePackId: "maritime.constraints",
    allowedActionTypeIds: ["sg.maritime.request_port_call_readiness_assessment"],
    parameters: {},
    isolation: {
      mode: "detached",
      externalWrites: "proposal_only",
      snapshotPolicy: "manual"
    },
    createdAt: "2026-07-22T00:00:00.000Z",
    updatedAt: "2026-07-22T00:00:00.000Z",
    ...patch
  };
}
