import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  dataConnectionArtifactBranchMatches,
  dataConnectionBranchResolutionOrder,
  dataConnectionProjectScope
} from "./project_scope.js";

describe("Data Connection artifact branch scope", () => {
  it("normalizes the current branch and ordered unique fallbacks", () => {
    const scope = dataConnectionProjectScope({
      branchName: " feature/orders ",
      fallbackBranchNames: [" release/stable ", "main", "release/stable", "feature/orders"]
    });

    assert.deepEqual(scope, {
      branchName: "feature/orders",
      fallbackBranchNames: ["release/stable", "main"]
    });
    assert.deepEqual(dataConnectionBranchResolutionOrder(scope), [
      "feature/orders",
      "release/stable",
      "main"
    ]);
  });

  it("treats legacy artifacts without a branch as main only", () => {
    assert.equal(dataConnectionArtifactBranchMatches({}, "main"), true);
    assert.equal(dataConnectionArtifactBranchMatches({}, "feature/orders"), false);
    assert.deepEqual(dataConnectionBranchResolutionOrder(), ["main"]);
  });
});
