import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createPlatformSimulationService } from "../../platform_simulation.js";
import { createSimulationProfileDispatcher } from "../../profile-registry/simulation_profile_dispatcher.js";
import { createSimulationProfileRegistry } from "../../profile-registry/simulation_profile_registry.js";
import { createMaritimePortCallProfile } from "./maritime_port_call_profile.js";
import {
  MARITIME_PORT_CALL_SCENARIO_PARAMETER
} from "./maritime_port_call_input.js";
import {
  MARITIME_PORT_CALL_ACTION_TYPE_ID,
  MARITIME_PORT_CALL_PROFILE_ID
} from "./maritime_port_call_profile.js";
import { MARITIME_PORT_CALL_PROFILE_MANIFEST } from "./maritime_port_call_profile_manifest.js";
import { maritimePortCallScenarioFixture } from "./maritime_port_call_test_support.js";

describe("maritime port call simulation profile", () => {
  it("registers the versioned manifest as the single Profile capability contract", () => {
    assert.deepEqual(createMaritimePortCallProfile().manifest, MARITIME_PORT_CALL_PROFILE_MANIFEST);
    assert.equal(MARITIME_PORT_CALL_PROFILE_ID, MARITIME_PORT_CALL_PROFILE_MANIFEST.profileId);
    assert.equal(MARITIME_PORT_CALL_ACTION_TYPE_ID, MARITIME_PORT_CALL_PROFILE_MANIFEST.allowedActionTypeIds[0]);
  });

  it("runs the governed scenario through the generic Simulation ledger and evidence path", async () => {
    const registry = createSimulationProfileRegistry([createMaritimePortCallProfile()]);
    const simulation = createPlatformSimulationService({
      adapters: { tickRunner: createSimulationProfileDispatcher(registry) },
      profileRegistry: registry
    });
    const scenarioInput = maritimePortCallScenarioFixture();
    const scenario = await simulation.createScenario({
      scenarioId: "tenaga-baru-i-port-call-decision",
      name: "TENAGA BARU I port call decision",
      profile: MARITIME_PORT_CALL_PROFILE_ID,
      rulePackId: MARITIME_PORT_CALL_PROFILE_MANIFEST.rulePack.id,
      allowedActionTypeIds: [MARITIME_PORT_CALL_ACTION_TYPE_ID],
      parameters: {
        [MARITIME_PORT_CALL_SCENARIO_PARAMETER]: scenarioInput
      }
    });
    const run = await simulation.createRun(scenario.scenario.scenarioId, {
      runId: "tenaga-baru-i-run-one",
      snapshot: {
        snapshotId: "snapshot:tenaga-baru-i:one",
        ontologyVersion: "sg-maritime-ontology-v1",
        frozenAt: "2026-07-22T00:00:00.000Z"
      }
    });

    assert.equal(run.run.profileBinding?.profileId, MARITIME_PORT_CALL_PROFILE_ID);
    assert.equal(run.run.profileBinding?.executionMode, "inline");
    assert.equal(run.run.profileBinding?.solver?.id, MARITIME_PORT_CALL_PROFILE_MANIFEST.solver?.id);

    const tick = await simulation.advanceRunTick(run.run.runId, {
      simTime: "2026-07-22T00:01:00.000Z"
    });
    assert.equal(tick.states.filter((state) => state.objectTypeId === "DecisionOption").length, 4);
    assert.equal(tick.metrics.filter((metric) => metric.metricKey.startsWith("maritime.port_call.option.")).length, 40);
    assert.ok(tick.events.some((event) => event.eventType === "simulation.decision_option.recommended"));
    assert.equal(tick.tick.diagnostics?.[0]?.rulePackId, MARITIME_PORT_CALL_PROFILE_MANIFEST.rulePack.id);

    const evidence = await simulation.proposalEvidence({ runId: run.run.runId });
    assert.equal(evidence.evidence.profileBinding?.profileId, MARITIME_PORT_CALL_PROFILE_ID);
    assert.ok((evidence.evidence.proposalActions?.length ?? 0) >= 3);
    assert.ok(evidence.evidence.proposalActions?.every((action) => action.actionTypeId === MARITIME_PORT_CALL_ACTION_TYPE_ID));
  });

  it("rejects malformed maritime scenarios before a run can be created", async () => {
    const registry = createSimulationProfileRegistry([createMaritimePortCallProfile()]);
    const simulation = createPlatformSimulationService({
      adapters: { tickRunner: createSimulationProfileDispatcher(registry) },
      profileRegistry: registry
    });

    await assert.rejects(
      () => simulation.createScenario({
        scenarioId: "invalid-maritime-scenario",
        name: "Invalid maritime scenario",
        profile: MARITIME_PORT_CALL_PROFILE_ID,
        allowedActionTypeIds: [MARITIME_PORT_CALL_ACTION_TYPE_ID],
        parameters: {}
      }),
      /maritime_input_missing/
    );
  });
});
