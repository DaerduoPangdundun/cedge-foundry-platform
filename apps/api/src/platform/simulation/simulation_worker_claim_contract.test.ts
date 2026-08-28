import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { normalizeSimulationWorkerClaimRequest } from "./simulation_worker_claim_contract.js";
import { SIMULATION_WORKER_PROFILE_CAPABILITY_SCHEMA_VERSION } from "#shared/simulation";

describe("simulation worker claim contract", () => {
  it("normalizes worker owner filters and bounded lease duration", () => {
    const claim = normalizeSimulationWorkerClaimRequest({
      body: {
        leaseMs: 500,
        runId: " run-one ",
        scenarioId: " scenario-one ",
        tickIndex: "2",
        registrationLeaseId: " registration-lease-one ",
        workerId: " worker-one "
      }
    });

    assert.equal(claim.workerId, "worker-one");
    assert.equal(claim.registrationLeaseId, "registration-lease-one");
    assert.equal(claim.leaseMs, 1000);
    assert.deepEqual(claim.query, {
      runId: "run-one",
      scenarioId: "scenario-one",
      tickIndex: 2
    });
  });

  it("uses fallback worker id and caps excessive lease duration", () => {
    const claim = normalizeSimulationWorkerClaimRequest({
      body: { leaseMs: 999_999, registrationLeaseId: "registration-lease-one" },
      fallbackWorkerId: " actor-one "
    });

    assert.equal(claim.workerId, "actor-one");
    assert.equal(claim.leaseMs, 300_000);
    assert.deepEqual(claim.query, {});
  });

  it("rejects missing worker id and invalid fields", () => {
    assert.throws(
      () => normalizeSimulationWorkerClaimRequest({ body: {} }),
      /simulation worker claim workerId is required/
    );
    assert.throws(
      () => normalizeSimulationWorkerClaimRequest({
        body: { leaseMs: -1, registrationLeaseId: "registration-lease-one", workerId: "worker-one" }
      }),
      /simulation worker claim leaseMs must be a positive integer/
    );
    assert.throws(
      () => normalizeSimulationWorkerClaimRequest({
        body: { tickIndex: "0", registrationLeaseId: "registration-lease-one", workerId: "worker-one" }
      }),
      /simulation worker claim tickIndex must be a positive integer/
    );
    assert.throws(
      () => normalizeSimulationWorkerClaimRequest({ body: { workerId: "worker-one" } }),
      /simulation worker claim registrationLeaseId is required/
    );
  });

  it("normalizes exact Profile capabilities into deterministic claim selectors", () => {
    const capability = capabilityFixture();
    const claim = normalizeSimulationWorkerClaimRequest({
      body: { workerId: "worker-one", registrationLeaseId: "registration-lease-one", capabilities: [capability, structuredClone(capability)] }
    });

    assert.equal(claim.capabilities.length, 1);
    assert.equal(claim.query.capabilityKeys?.length, 1);
    assert.match(claim.query.capabilityKeys?.[0] ?? "", /maritime\.port_call_resilience/);
    assert.throws(
      () => normalizeSimulationWorkerClaimRequest({
        body: { workerId: "worker-one", registrationLeaseId: "registration-lease-one", capabilities: [{ ...capability, manifestDigest: "" }] }
      }),
      /manifestDigest is required/
    );
  });
});

function capabilityFixture() {
  return {
    schemaVersion: SIMULATION_WORKER_PROFILE_CAPABILITY_SCHEMA_VERSION,
    profileId: "maritime.port_call_resilience/v1",
    profileVersion: "1",
    manifestDigest: "sha256:manifest",
    executionInputSchemaVersion: "platform.simulation-scenario-set/v1",
    exchangeInputSchemaVersion: "maritime.input/v1",
    projectionSchemaVersion: "maritime.projection/v1",
    rulePack: { id: "maritime.rule-pack", version: "1" }
  };
}
