import { afterEach, describe, expect, it, vi } from "vitest";
import {
  loadSimulationProposalEvidence,
  simulationProposalEvidencePath
} from "./simulationProposalEvidenceClient";
import { createProjectScopedSimulationUrl } from "./simulationClientUrl";

describe("simulationProposalEvidenceClient", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("builds the proposal evidence path with encoded query filters", () => {
    expect(simulationProposalEvidencePath("run one", {
      eventType: "city zone updated",
      limit: 50,
      metricKey: "city.population",
      objectId: "zone north",
      objectTypeId: "city zone"
    })).toBe(
      "/api/simulation-runs/run%20one/proposal-evidence?eventType=city+zone+updated&metricKey=city.population&objectTypeId=city+zone&objectId=zone+north&limit=50"
    );
  });

  it("loads a shared typed proposal evidence bundle through apiGet", async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      headers: new Headers({ "content-type": "application/json" }),
      json: async () => ({
        evidence: {
          eventIds: ["event-one"],
          generatedAt: "2026-06-26T00:00:00.000Z",
          metricIds: ["metric-one"],
          objectStateRefs: [{
            objectId: "zone-north",
            objectTypeId: "city_zone",
            tickIndex: 1
          }],
          runId: "run-proposal",
          scenarioId: "scenario-proposal"
        },
        kind: "simulation_proposal_evidence",
        limit: 1000,
        runId: "run-proposal"
      })
    }));
    vi.stubGlobal("fetch", fetchMock);

    const result = await loadSimulationProposalEvidence(
      createProjectScopedSimulationUrl("project-one"),
      "run-proposal"
    );

    expect(result.kind).toBe("simulation_proposal_evidence");
    expect(result.evidence.eventIds).toEqual(["event-one"]);
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/simulation-runs/run-proposal/proposal-evidence?projectId=project-one",
      expect.objectContaining({ credentials: "same-origin" })
    );
  });

  it("rejects non-proposal evidence responses", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({
      ok: true,
      headers: new Headers({ "content-type": "application/json" }),
      json: async () => ({
        kind: "simulation_events",
        events: []
      })
    })));

    await expect(loadSimulationProposalEvidence(
      createProjectScopedSimulationUrl("project-one"),
      "run-proposal"
    )).rejects.toThrow("simulation proposal evidence client received invalid response");
  });
});
