import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  MARITIME_PORT_CALL_SCENARIO_PARAMETER,
  maritimePortCallScenarioFromParameters,
  validateMaritimePortCallParameters
} from "./maritime_port_call_input.js";
import { maritimePortCallScenarioFixture } from "./maritime_port_call_test_support.js";

describe("maritime port call input", () => {
  it("accepts a versioned synthetic overlay with frozen object versions", () => {
    const scenario = maritimePortCallScenarioFixture();
    const parameters = { [MARITIME_PORT_CALL_SCENARIO_PARAMETER]: scenario };

    assert.equal(maritimePortCallScenarioFromParameters(parameters)?.baseline.vesselId, "name:tenaga-baru-i:id");
    assert.deepEqual(validateMaritimePortCallParameters(parameters), []);
  });

  it("rejects unlabelled scenario data and incomplete snapshot identity", () => {
    const unlabelled = {
      ...maritimePortCallScenarioFixture(),
      dataClass: "synthetic"
    };
    assert.equal(validateMaritimePortCallParameters({
      [MARITIME_PORT_CALL_SCENARIO_PARAMETER]: unlabelled
    })[0]?.code, "maritime_input_invalid");

    const missingVersions = maritimePortCallScenarioFixture({
      governance: {
        ...maritimePortCallScenarioFixture().governance,
        snapshotObjectVersions: {}
      }
    });
    assert.equal(validateMaritimePortCallParameters({
      [MARITIME_PORT_CALL_SCENARIO_PARAMETER]: missingVersions
    })[0]?.code, "maritime_snapshot_versions_missing");
  });
});
