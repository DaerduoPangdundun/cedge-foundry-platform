import assert from "node:assert/strict";
import test from "node:test";
import { bindSimulationLaunchToLiveProfile } from "./simulation_launch_publication.mjs";

const digest = `sha256:${"a".repeat(64)}`;

test("binds an evidence-only exchange launch to an Action-free live Profile", () => {
  const bound = bindSimulationLaunchToLiveProfile({
    schemaVersion: "platform.simulation-launch/v1",
    profileId: "domain.resilience/v1",
    proposal: { create: false },
    bootstrap: {
      path: "/api/simulations/exchanges/runs",
      body: { governance: { mode: "shadow", externalWrites: false } }
    }
  }, { profiles: [{ status: "ready", profileId: "domain.resilience/v1", allowedActionTypeIds: [], manifestDigest: digest }] });
  assert.deepEqual(bound.bootstrap.body.simulationBinding, {
    schemaVersion: "platform.simulation-profile-binding/v1",
    profileId: "domain.resilience/v1",
    actionTypeIds: [],
    manifestDigest: digest
  });
});

test("fails closed for an unsafe evidence-only launch", () => {
  assert.throws(() => bindSimulationLaunchToLiveProfile({
    schemaVersion: "platform.simulation-launch/v1",
    profileId: "domain.resilience/v1",
    proposal: { create: false },
    bootstrap: {
      path: "/api/simulations/exchanges/runs",
      body: { governance: { mode: "actual", externalWrites: true } }
    }
  }, { profiles: [{ status: "ready", profileId: "domain.resilience/v1", allowedActionTypeIds: [], manifestDigest: digest }] }), /shadow-only/);
});

test("binds the logical exchange inside an async worker transport envelope", () => {
  const bound = bindSimulationLaunchToLiveProfile({
    schemaVersion: "platform.simulation-launch/v1",
    profileId: "domain.resilience/v1",
    proposal: { create: false },
    bootstrap: {
      path: "/api/simulations/exchanges/jobs",
      body: {
        schemaVersion: "platform.simulation-exchange-job/v1",
        exchange: { governance: { mode: "shadow", externalWrites: false } },
        execution: { jobId: "job-one", maxAttempts: 3 }
      }
    }
  }, { profiles: [{
    status: "ready",
    profileId: "domain.resilience/v1",
    profileVersion: "2",
    allowedActionTypeIds: [],
    manifestDigest: digest,
    exchange: {
      inputSchemaVersions: ["domain.resilience.input/v1"],
      projectionSchemaVersions: ["domain.resilience.projection/v1"]
    }
  }] });
  assert.deepEqual(bound.bootstrap.body.exchange.simulationBinding, {
    schemaVersion: "platform.simulation-profile-binding/v1",
    profileId: "domain.resilience/v1",
    profileVersion: "2",
    inputSchemaVersion: "domain.resilience.input/v1",
    acceptedProjectionSchemaVersions: ["domain.resilience.projection/v1"],
    actionTypeIds: [],
    manifestDigest: digest
  });
});

test("retains Action and Ontology requirements for Proposal-producing launches", () => {
  assert.throws(() => bindSimulationLaunchToLiveProfile({
    schemaVersion: "platform.simulation-launch/v1",
    profileId: "domain.decision/v1",
    proposal: { create: true },
    bootstrap: { path: "/api/simulations/domain/bootstrap", body: {} }
  }, { profiles: [{ status: "ready", profileId: "domain.decision/v1", allowedActionTypeIds: [], manifestDigest: digest }] }), /no governed ActionTypes/);
});

test("binds candidate and baseline bodies to the same live Proposal Profile", () => {
  const bound = bindSimulationLaunchToLiveProfile({
    schemaVersion: "platform.simulation-launch/v1",
    profileId: "domain.decision/v1",
    proposal: { create: true },
    bootstrap: {
      path: "/api/simulations/domain/bootstrap",
      body: { ontologyBindings: { schemaVersion: "ontology/v1" } }
    },
    comparison: {
      mode: "scenario_delta",
      baseline: {
        body: { ontologyBindings: { schemaVersion: "ontology/v1" } }
      }
    }
  }, { profiles: [{
    status: "ready",
    profileId: "domain.decision/v1",
    profileVersion: "3",
    allowedActionTypeIds: ["domain.propose_decision"],
    manifestDigest: digest
  }] });

  assert.deepEqual(bound.bootstrap.body.simulationBinding, bound.comparison.baseline.body.simulationBinding);
  assert.equal(bound.bootstrap.body.simulationBinding.profileVersion, "3");
  assert.deepEqual(bound.bootstrap.body.simulationBinding.actionTypeIds, ["domain.propose_decision"]);
});
