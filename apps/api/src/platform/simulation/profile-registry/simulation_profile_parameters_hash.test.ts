import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { simulationProfileParametersHash } from "./simulation_profile_parameters_hash.js";

describe("simulation profile parameters hash", () => {
  it("is stable across object key order while preserving array order", () => {
    const first = simulationProfileParametersHash({ b: 2, a: { y: 2, x: 1 }, list: [1, 2] });
    const reordered = simulationProfileParametersHash({ list: [1, 2], a: { x: 1, y: 2 }, b: 2 });
    const changed = simulationProfileParametersHash({ list: [2, 1], a: { x: 1, y: 2 }, b: 2 });

    assert.match(first, /^sha256:[a-f0-9]{64}$/);
    assert.equal(first, reordered);
    assert.notEqual(first, changed);
  });
});
