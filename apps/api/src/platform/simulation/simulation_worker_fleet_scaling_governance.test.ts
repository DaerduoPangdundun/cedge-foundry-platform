import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { validatePlatformActionTypeDefinitions } from "../../actions/validation/platform_action_registry_validation.js";
import { simulationWorkerFleetCapacityChangeActionType } from "./simulation_worker_fleet_scaling_governance.js";

describe("Simulation Worker Fleet capacity-change governance", () => {
  it("registers a high-risk approval action that cannot execute in the Foundry process", () => {
    const action = simulationWorkerFleetCapacityChangeActionType();
    assert.equal(action.id, "platform.simulation-worker-fleet.capacity-change");
    assert.equal(action.version, "1.0.0");
    assert.equal(action.riskLevel, "high");
    assert.equal(action.approvalRequired, true);
    assert.equal(action.executionMode, "blocked");
    assert.equal(action.executor?.supported, false);
    assert.equal(action.executor?.isolation, "external_worker");
    assert.equal(action.executor?.governedTaskId, "platform.simulation-worker-fleet-capacity-change/v1");
    assert.equal(action.parameters.every((parameter) => parameter.required), true);
    assert.equal(action.guardrails.includes("compare_and_set_current_capacity_required"), true);
    assert.equal(action.guardrails.includes("idempotent_provider_client_token_required"), true);

    const validation = validatePlatformActionTypeDefinitions([action], {
      objectTypeIds: ["SimulationWorkerFleetCapacity"],
      toolboxIds: ["platform.core"]
    });
    assert.equal(validation.ok, true, JSON.stringify(validation.issues));
    assert.equal(validation.summary.errors, 0);
  });
});
