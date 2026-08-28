import assert from "node:assert/strict";
import test from "node:test";
import {
  routeLogicBranchContext,
  routeLogicRuntimeConfiguration
} from "./logic_function_route_model.js";

test("parses branch and version-target selectors without treating main as a branch", () => {
  assert.deepEqual(
    routeLogicBranchContext(new URL("http://localhost/functions?branchName=feature%2Fscore&versionTarget=2.0.0")),
    { branchName: "feature/score", versionTarget: "2.0.0" }
  );
  assert.deepEqual(
    routeLogicBranchContext(new URL("http://localhost/functions?branchName=main")),
    {}
  );
  assert.throws(
    () => routeLogicBranchContext(new URL("http://localhost/functions?branchName=feature%2F..%2Fsecret")),
    /invalid Function branchName/
  );
});

test("parses version-scoped runtime resources including snapshot mode", () => {
  assert.deepEqual(routeLogicRuntimeConfiguration({
    timeoutMs: 120_000,
    memoryMb: 2048,
    snapshotMode: "enabled"
  }), {
    timeoutMs: 120_000,
    memoryMb: 2048,
    snapshotMode: "enabled",
    source: "version_override"
  });
});

test("rejects manual inheritance because publication resolves the source version", () => {
  assert.throws(
    () => routeLogicRuntimeConfiguration({
      timeoutMs: 120_000,
      inheritFromPreviousStable: true
    }),
    /inheritance is resolved during publication/
  );
});

test("rejects empty and invalid runtime overrides", () => {
  assert.throws(() => routeLogicRuntimeConfiguration({}), /requires at least one override/);
  assert.throws(
    () => routeLogicRuntimeConfiguration({ snapshotMode: "other" as "enabled" }),
    /snapshotMode must be/
  );
});
