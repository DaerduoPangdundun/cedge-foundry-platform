import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  matchSimulationProposalEvidenceRoute
} from "./simulation_proposal_evidence_route_contract.js";

describe("simulation proposal evidence route contract", () => {
  it("matches the run-scoped proposal evidence route as read-scoped simulation access", () => {
    const match = matchSimulationProposalEvidenceRoute(
      "GET",
      url("/api/simulation-runs/run-one/proposal-evidence?projectId=project-one&resourceId=resource-one")
    );

    assert.equal(match?.accessMode, "read");
    assert.equal(match?.area, "simulation");
    assert.equal(match?.kind, "proposal_evidence");
    assert.deepEqual(match?.params, {
      runId: "run-one"
    });
    assert.deepEqual(match?.scope, {
      projectId: "project-one",
      resourceId: "resource-one"
    });
  });

  it("returns null for proposal-like mutation paths and non-GET requests", () => {
    assert.equal(
      matchSimulationProposalEvidenceRoute("GET", url("/api/simulation-runs/run-one/proposals")),
      null
    );
    assert.equal(
      matchSimulationProposalEvidenceRoute("POST", url("/api/simulation-runs/run-one/proposal-evidence")),
      null
    );
  });
});

function url(path: string): URL {
  return new URL(path, "http://127.0.0.1");
}
